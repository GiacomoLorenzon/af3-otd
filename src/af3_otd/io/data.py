"""Load frozen AF3 features and experimental coordinate residual targets."""

from __future__ import annotations

import csv
import json
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

import gemmi
import numpy as np
from Bio.Align import PairwiseAligner
from rich.progress import Progress

AA = "ACDEFGHIKLMNPQRSTVWY"
AA_INDEX = {letter: index for index, letter in enumerate(AA)}
UNKNOWN_AA = len(AA)
BACKBONE_ATOMS = ("N", "CA", "C", "O")


# Keep compact, aligned examples in RAM across epochs.  Caching padded pair
# tensors would use about 109 MiB per protein at L=384; the unpadded form is
# substantially smaller while preserving fixed shapes at the model boundary.
_ROW_CACHE: dict[tuple[str, ...], dict[str, np.ndarray | int]] = {}
_ROW_CACHE_LOCK = Lock()


def ca_chain(path: str | Path, chain_name: str) -> tuple[str, np.ndarray]:
    """Return polymer sequence and C-alpha coordinates for one chain."""
    structure = gemmi.read_structure(str(path))
    chain = structure[0][chain_name]
    sequence, coordinates = [], []
    for residue in chain.get_polymer():
        atom = residue.find_atom("CA", "*")
        if atom is None:
            continue
        info = gemmi.find_tabulated_residue(residue.name)
        letter = info.one_letter_code.upper() if info.is_amino_acid() else "X"
        sequence.append(letter)
        coordinates.append([atom.pos.x, atom.pos.y, atom.pos.z])
    return (
        "".join(sequence),
        np.asarray(coordinates, dtype=np.float32),
    )


def backbone_chain(path: str | Path, chain_name: str):
    """Return sequence, N-CA-C-O coordinates and atom mask for one chain."""
    chain = gemmi.read_structure(str(path))[0][chain_name]
    sequence, coordinates, masks = [], [], []
    for residue in chain.get_polymer():
        ca = residue.find_atom("CA", "*")
        if ca is None:
            continue
        info = gemmi.find_tabulated_residue(residue.name)
        sequence.append(info.one_letter_code.upper() if info.is_amino_acid() else "X")
        residue_coordinates, residue_mask = [], []
        for name in BACKBONE_ATOMS:
            atom = residue.find_atom(name, "*")
            residue_mask.append(atom is not None)
            residue_coordinates.append(
                [atom.pos.x, atom.pos.y, atom.pos.z] if atom is not None else [0, 0, 0]
            )
        coordinates.append(residue_coordinates)
        masks.append(residue_mask)
    return (
        "".join(sequence),
        np.asarray(coordinates, dtype=np.float32),
        np.asarray(masks, dtype=bool),
    )


def ca_plddt(path: str | Path, chain_name: str) -> np.ndarray:
    """Return C-alpha B factors, used by AF3 to store pLDDT."""
    chain = gemmi.read_structure(str(path))[0][chain_name]
    return np.asarray(
        [
            residue.find_atom("CA", "*").b_iso
            for residue in chain.get_polymer()
            if residue.find_atom("CA", "*") is not None
        ],
        dtype=np.float32,
    )


def aligned_indices(left: str, right: str) -> tuple[np.ndarray, np.ndarray]:
    """Indices of residue pairs in a global sequence alignment."""
    aligner = PairwiseAligner()
    aligner.mode = "global"
    aligner.match_score = 2
    aligner.mismatch_score = -1
    aligner.open_gap_score = -5
    aligner.extend_gap_score = -0.5
    alignment = aligner.align(left, right)[0]
    left_indices, right_indices = [], []
    for (left_start, left_end), (right_start, right_end) in zip(*alignment.aligned):
        length = min(left_end - left_start, right_end - right_start)
        left_indices.extend(range(left_start, left_start + length))
        right_indices.extend(range(right_start, right_start + length))
    return np.asarray(left_indices), np.asarray(right_indices)


def kabsch_align(
    moving: np.ndarray, reference: np.ndarray, mask: np.ndarray | None = None
) -> np.ndarray:
    """Rigidly align ``moving`` onto ``reference`` using valid C-alpha atoms."""
    if moving.shape != reference.shape or moving.shape[-1] != 3:
        raise ValueError(
            f"expected matching [L, 3] arrays, got {moving.shape}, {reference.shape}"
        )
    valid = (
        np.ones(moving.shape[0], dtype=bool) if mask is None else np.asarray(mask, bool)
    )
    if valid.sum() < 3:
        raise ValueError("Kabsch alignment needs at least three valid residues")
    moving_center = moving[valid].mean(axis=0)
    reference_center = reference[valid].mean(axis=0)
    covariance = (moving[valid] - moving_center).T @ (
        reference[valid] - reference_center
    )
    u, _, vt = np.linalg.svd(covariance)
    correction = np.eye(3, dtype=np.float32)
    correction[-1, -1] = np.sign(np.linalg.det(u @ vt))
    rotation = u @ correction @ vt
    return (moving - moving_center) @ rotation + reference_center


def align_backbone(moving, moving_ca, reference_ca):
    """Apply the C-alpha Kabsch transform to an [...,3] backbone array."""
    moving_center = moving_ca.mean(axis=0)
    reference_center = reference_ca.mean(axis=0)
    covariance = (moving_ca - moving_center).T @ (reference_ca - reference_center)
    u, _, vt = np.linalg.svd(covariance)
    correction = np.eye(3, dtype=np.float32)
    correction[-1, -1] = np.sign(np.linalg.det(u @ vt))
    rotation = u @ correction @ vt
    return (moving - moving_center) @ rotation + reference_center


def numbered_links(path, chain_name, indices):
    """Sequence adjacency from one structure, without experimental pairing."""
    chain = gemmi.read_structure(str(path))[0][chain_name]
    residues = [
        r for r in chain.get_polymer() if r.find_atom("CA", "*") is not None
    ]
    identifiers = [(r.seqid.num, r.seqid.icode.strip()) for r in residues]
    links = []
    for left, right in zip(indices[:-1], indices[1:]):
        left_num, left_code = identifiers[left]
        right_num, right_code = identifiers[right]
        inserted = (
            right_num == left_num
            and bool(right_code)
            and ord(right_code) == (ord(left_code) + 1 if left_code else ord("A"))
        )
        links.append(right == left + 1 and (right_num == left_num + 1 or inserted))
    return np.asarray(links, dtype=bool)


def aligned_backbone_mask(row, true_indices, pred_indices):
    """Consecutive aligned links in both prediction and experiment."""

    return numbered_links(
        row["prediction_cif"], row.get("pred_chain", "A"), pred_indices
    ) & numbered_links(row["target_cif"], row["target_chain"], true_indices)


def continuous_backbone_links(backbone, atom_mask, links):
    """Reject numbered neighbours separated by a non-physical chain break."""
    links = np.asarray(links, dtype=bool).copy()
    atom_mask = np.asarray(atom_mask, dtype=bool)
    backbone = np.asarray(backbone)
    cn_valid = atom_mask[:-1, 2] & atom_mask[1:, 0]
    ca_valid = atom_mask[:-1, 1] & atom_mask[1:, 1]
    cn = np.linalg.norm(backbone[:-1, 2] - backbone[1:, 0], axis=-1)
    ca = np.linalg.norm(backbone[:-1, 1] - backbone[1:, 1], axis=-1)
    return links & (~cn_valid | (cn <= 2.5)) & (~ca_valid | (ca <= 6.0))


def _pad(array: np.ndarray, length: int, pad_to: int, value: float = 0) -> np.ndarray:
    widths = [(0, pad_to - length)] + [(0, 0)] * (array.ndim - 1)
    return np.pad(array, widths, constant_values=value)


def _pad_pairwise(array: np.ndarray, length: int, pad_to: int) -> np.ndarray:
    return np.pad(array, ((0, pad_to - length), (0, pad_to - length), (0, 0)))


def _row_cache_key(row: dict[str, str]) -> tuple[str, ...]:
    return (
        str(row["target_cif"]),
        str(row["target_chain"]),
        str(row["prediction_cif"]),
        str(row.get("pred_chain", "A")),
        str(row["embeddings_npz"]),
        str(row["distogram_npz"]),
        str(row.get("confidence_json", "")),
    )


def _load_aligned_row(
    row: dict[str, str], include_pair_features=True, include_confidence_features=False
) -> dict[str, np.ndarray | int]:
    """Load and align one compact, unpadded protein example."""
    true_sequence, true_backbone, true_atom_mask = backbone_chain(
        row["target_cif"], row["target_chain"]
    )
    pred_sequence, pred_backbone, pred_atom_mask = backbone_chain(
        row["prediction_cif"], row.get("pred_chain", "A")
    )
    true_coordinates = true_backbone[:, 1]
    pred_coordinates = pred_backbone[:, 1]
    true_indices, pred_indices = aligned_indices(true_sequence, pred_sequence)
    length = len(true_indices)
    if length < 20:
        raise ValueError(f"aligned length {length} is below 20")

    x_pred = pred_coordinates[pred_indices]
    x_true = kabsch_align(true_coordinates[true_indices], x_pred)
    residual = x_true - x_pred
    backbone_pred = pred_backbone[pred_indices]
    backbone_true = align_backbone(
        true_backbone[true_indices], true_coordinates[true_indices], x_pred
    )
    backbone_atom_mask = true_atom_mask[true_indices] & pred_atom_mask[pred_indices]
    backbone_residual = backbone_true - backbone_pred

    with np.load(row["embeddings_npz"]) as archive:
        single = np.asarray(archive["single_embeddings"], np.float32)[pred_indices]
        if include_pair_features:
            pair_all = np.asarray(archive["pair_embeddings"], np.float32)
            pair = pair_all[pred_indices[:, None], pred_indices[None, :]]
        else:
            pair = np.empty((length, length, 0), dtype=np.float32)
    if include_pair_features:
        with np.load(row["distogram_npz"]) as archive:
            distogram_all = np.asarray(archive["distogram"], np.float32)
            distogram = distogram_all[pred_indices[:, None], pred_indices[None, :]]
    else:
        distogram = np.empty((length, length, 0), dtype=np.float32)

    if include_confidence_features:
        plddt = ca_plddt(row["prediction_cif"], row.get("pred_chain", "A"))[
            pred_indices
        ]
        confidence_path = Path(row["confidence_json"])
        pae_all = np.asarray(json.loads(confidence_path.read_text())["pae"], np.float32)
        if pae_all.shape[0] <= int(pred_indices.max()):
            raise ValueError(
                f"PAE shape {pae_all.shape} does not cover aligned prediction"
            )
        pae = pae_all[pred_indices[:, None], pred_indices[None, :]]
        # Fixed, inference-time transformations.  They do not use targets.
        single = np.concatenate([single, ((100.0 - plddt) / 100.0)[:, None]], axis=-1)
        pair = np.concatenate([pair, (np.clip(pae, 0, 30) / 30.0)[..., None]], axis=-1)

    tokens = np.asarray(
        [AA_INDEX.get(pred_sequence[index], UNKNOWN_AA) for index in pred_indices],
        dtype=np.int32,
    )
    backbone_mask = continuous_backbone_links(
        backbone_true,
        backbone_atom_mask,
        aligned_backbone_mask(row, true_indices, pred_indices),
    )
    return {
        "single": single,
        "pair": pair,
        "distogram": distogram,
        "tokens": tokens,
        "x_pred": x_pred,
        "x_true": x_true,
        "residual": residual,
        "backbone_pred": backbone_pred,
        "backbone_pred_atom_mask": pred_atom_mask[pred_indices],
        "backbone_pred_links": continuous_backbone_links(
            backbone_pred, pred_atom_mask[pred_indices],
            numbered_links(row["prediction_cif"], row.get("pred_chain", "A"), pred_indices),
        ),
        "backbone_true": backbone_true,
        "backbone_residual": backbone_residual,
        "backbone_atom_mask": backbone_atom_mask,
        "backbone_mask": backbone_mask,
        "length": length,
    }


def _cached_aligned_row(
    row: dict[str, str], include_pair_features=True, include_confidence_features=False
) -> dict[str, np.ndarray | int]:
    key = _row_cache_key(row) + (
        str(include_pair_features),
        str(include_confidence_features),
    )
    with _ROW_CACHE_LOCK:
        cached = _ROW_CACHE.get(key)
    if cached is not None:
        return cached
    loaded = _load_aligned_row(
        row,
        include_pair_features=include_pair_features,
        include_confidence_features=include_confidence_features,
    )
    with _ROW_CACHE_LOCK:
        # Another prefetch thread may have completed the same row first.
        return _ROW_CACHE.setdefault(key, loaded)


def load_row(
    row: dict[str, str],
    pad_to: int = 384,
    *,
    include_pair_features=True,
    include_confidence_features=False,
    cache=True,
) -> dict[str, np.ndarray | int]:
    """Return one aligned, fixed-shape example.

    ``cache=False`` is intended for long-running training jobs: pair features
    are large enough that retaining an entire epoch can exhaust host memory.
    """
    loader = _cached_aligned_row if cache else _load_aligned_row
    compact = loader(
        row,
        include_pair_features=include_pair_features,
        include_confidence_features=include_confidence_features,
    )
    length = int(compact["length"])
    if length > pad_to:
        raise ValueError(f"aligned length {length} is outside [20, {pad_to}]")
    return {
        "single": _pad(compact["single"], length, pad_to),
        "pair": _pad_pairwise(compact["pair"], length, pad_to),
        "distogram": _pad_pairwise(compact["distogram"], length, pad_to),
        "tokens": _pad(compact["tokens"], length, pad_to, UNKNOWN_AA),
        "x_pred": _pad(compact["x_pred"], length, pad_to),
        "x_true": _pad(compact["x_true"], length, pad_to),
        "residual": _pad(compact["residual"], length, pad_to),
        "backbone_pred": _pad(compact["backbone_pred"], length, pad_to),
        "backbone_pred_atom_mask": _pad(compact["backbone_pred_atom_mask"], length, pad_to),
        "backbone_pred_links": _pad(compact["backbone_pred_links"], length - 1, pad_to - 1),
        "backbone_true": _pad(compact["backbone_true"], length, pad_to),
        "backbone_residual": _pad(compact["backbone_residual"], length, pad_to),
        "backbone_atom_mask": _pad(compact["backbone_atom_mask"], length, pad_to),
        "mask": np.arange(pad_to) < length,
        "backbone_mask": _pad(compact["backbone_mask"], length - 1, pad_to - 1),
        "length": length,
    }


def read_manifest(path: str | Path) -> list[dict[str, str]]:
    with open(path, newline="") as handle:
        return list(csv.DictReader(handle))


class RichProteinLoader:
    """Load proteins concurrently with a bounded, ordered prefetch window."""

    def __init__(
        self,
        rows,
        pad_to: int | tuple[int, ...],
        progress: Progress,
        task_id,
        *,
        include_pair_features=True,
        include_confidence_features=False,
        max_workers=2,
        prefetch=2,
        cache=False,
    ):
        self.rows = rows
        self.include_pair_features = include_pair_features
        self.include_confidence_features = include_confidence_features
        self.pad_to = pad_to
        self.progress = progress
        self.task_ids = (task_id,) if isinstance(task_id, int) else tuple(task_id)
        if max_workers < 0:
            raise ValueError("max_workers must be non-negative")
        if prefetch < 1:
            raise ValueError("prefetch must be at least 1")
        self.max_workers = min(max_workers, prefetch)
        self.prefetch = prefetch
        self.cache = cache

    def _load(self, metadata):
        pad_to = self.pad_to
        if not isinstance(pad_to, int):
            length = len(metadata.get("sequence", ""))
            pad_to = next(
                (size for size in pad_to if size >= length),
                max(pad_to),
            )
        return load_row(
            metadata,
            pad_to,
            include_pair_features=self.include_pair_features,
            include_confidence_features=self.include_confidence_features,
            cache=self.cache,
        )

    def __iter__(self):
        rows = iter(self.rows)
        if self.max_workers == 0:
            for metadata in rows:
                protein_id = metadata["protein_id"]
                for task_id in self.task_ids:
                    self.progress.update(task_id, protein=protein_id)
                try:
                    yield metadata, self._load(metadata)
                except Exception as error:
                    self.progress.console.print(f"skip {protein_id}: {error}")
                finally:
                    for task_id in self.task_ids:
                        self.progress.advance(task_id)
            return
        with ThreadPoolExecutor(
            max_workers=self.max_workers, thread_name_prefix="protein-loader"
        ) as pool:
            pending = deque()

            def fill():
                while len(pending) < self.prefetch:
                    try:
                        metadata = next(rows)
                    except StopIteration:
                        break
                    pending.append((metadata, pool.submit(self._load, metadata)))

            fill()
            while pending:
                metadata, future = pending.popleft()
                protein_id = metadata["protein_id"]
                for task_id in self.task_ids:
                    self.progress.update(task_id, protein=protein_id)
                try:
                    item = future.result()
                    fill()
                    yield metadata, item
                except Exception as error:
                    self.progress.console.print(f"skip {protein_id}: {error}")
                    fill()
                finally:
                    for task_id in self.task_ids:
                        self.progress.advance(task_id)
