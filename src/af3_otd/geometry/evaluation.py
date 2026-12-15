"""Evaluation metrics for saved OTD ensembles."""
from __future__ import annotations

import argparse
import csv
from functools import partial
import json
import warnings
from pathlib import Path

from af3_otd.cuda import configure_cuda_toolkit

CUDA_TOOLKIT = configure_cuda_toolkit()

import jax
import jax.numpy as jnp
import numpy as np
from scipy.stats import pearsonr, rankdata, spearmanr
from rich.console import Console
from rich.progress import (
    BarColumn,
    MofNCompleteColumn,
    Progress,
    TextColumn,
    TimeElapsedColumn,
    TimeRemainingColumn,
)

from af3_otd.geometry.confidence import (
    af3_binned_pae,
    backbone_lddt_error_profile,
    backbone_pae_matrix,
    ca_lddt_error_profile,
    lddt_error_profile,
)
from af3_otd.io.data import aligned_indices
from af3_otd.geometry.frames import trace_frames as _trace_frames


def _evaluation_progress(paths):
    """Yield sample paths through a terminal-aware Rich progress display."""
    console = Console()
    progress = Progress(
        TextColumn("{task.description}"),
        BarColumn(),
        MofNCompleteColumn(),
        TimeElapsedColumn(),
        TimeRemainingColumn(),
        console=console,
        disable=not console.is_terminal,
    )
    with progress:
        task = progress.add_task("post-processing test proteins", total=len(paths))
        for path in paths:
            protein_id = path.stem.split("_", 1)[-1]
            progress.update(
                task, description=f"post-processing {protein_id}"
            )
            yield path
            progress.advance(task)


def ca_trace_frames(coordinates, eps=1e-8):
    """Build C-alpha frames [...,L,3,3], with basis vectors as columns.

    Interior residues use adjacent C-alphas. Termini use the two available
    neighbours on the same side, matching the decoder's frame convention.
    Fewer than three residues, nonfinite or collinear triplets remain invalid;
    these cannot define a unique 3D frame and are never filled with fake zeros.
    """
    coordinates = np.asarray(coordinates)
    if coordinates.ndim < 2 or coordinates.shape[-1] != 3:
        raise ValueError(f"invalid C-alpha coordinate shape: {coordinates.shape}")
    return _trace_frames(coordinates, np.ones(coordinates.shape[:-1], dtype=bool), eps, np)


def otd_pae_ca_frame(coordinate_samples, reference=None, eps=1e-8):
    """C-alpha local-frame approximation to directional OTD-PAE [L,L].

    Entry [i,j] follows the AF3 convention: residue i defines the alignment
    frame and the error is measured at residue j.
    Without ``reference``, the legacy pairwise-sample dispersion is returned.
    """
    samples = np.asarray(coordinate_samples)
    if samples.ndim != 3 or samples.shape[-1] != 3:
        raise ValueError(f"invalid sample shape: {samples.shape}")
    if len(samples) < 2:
        raise ValueError("at least two coordinate samples are required")
    frames, frame_valid = ca_trace_frames(samples, eps=eps)
    relative = samples[:, :, None, :] - samples[:, None, :, :]
    local = np.einsum("kjca,kijc->kija", frames, relative, optimize=True)
    del relative, frames

    length = samples.shape[1]
    if reference is not None:
        reference = np.asarray(reference)
        if reference.shape != samples.shape[1:]:
            raise ValueError(
                f"invalid reference shape: {reference.shape}, expected {samples.shape[1:]}"
            )
        reference_frames, reference_valid = ca_trace_frames(reference, eps=eps)
        reference_relative = reference[:, None, :] - reference[None, :, :]
        reference_local = np.einsum(
            "jca,ijc->ija", reference_frames, reference_relative, optimize=True
        )
        valid = frame_valid & reference_valid[None]
        differences = np.linalg.norm(local - reference_local[None], axis=-1)
        count = valid.sum(axis=0)
        return np.divide(
            np.where(valid[:, None, :], differences, 0).sum(axis=0),
            count[None, :],
            out=np.full((length, length), np.nan),
            where=count[None, :] > 0,
        ).T

    total = np.zeros((length, length), dtype=np.float64)
    count = np.zeros(length, dtype=np.int64)
    for left in range(len(samples) - 1):
        for start in range(left + 1, len(samples), 16):
            stop = min(start + 16, len(samples))
            valid_pairs = frame_valid[left] & frame_valid[start:stop]
            differences = np.linalg.norm(local[left] - local[start:stop], axis=-1)
            total += np.where(valid_pairs[:, None, :], differences, 0).sum(axis=0)
            count += valid_pairs.sum(axis=0)
    return np.divide(
        total,
        count[None, :],
        out=np.full((length, length), np.nan),
        where=count[None, :] > 0,
    ).T


def pae_ca_frame_sample_errors(coordinate_samples, reference, eps=1e-8,
                               sample_chunk_size=16):
    """Directional C-alpha-frame error for every sample, shaped [K,L,L].

    The last two axes use the AF3 convention [alignment frame, measured
    residue].  This is the unaveraged observable needed for PAE calibration.
    """
    samples = np.asarray(coordinate_samples)
    reference = np.asarray(reference)
    if samples.ndim != 3 or samples.shape[-1] != 3:
        raise ValueError(f"invalid sample shape: {samples.shape}")
    if reference.shape != samples.shape[1:]:
        raise ValueError(
            f"invalid reference shape: {reference.shape}, expected {samples.shape[1:]}"
        )
    reference_frames, reference_valid = ca_trace_frames(reference, eps=eps)
    reference_relative = reference[:, None, :] - reference[None, :, :]
    reference_local = np.einsum(
        "jca,ijc->ija", reference_frames, reference_relative, optimize=True
    )
    result = np.full(
        (len(samples), len(reference), len(reference)), np.nan,
        dtype=np.result_type(samples.dtype, np.float32),
    )
    for start in range(0, len(samples), sample_chunk_size):
        stop = min(start + sample_chunk_size, len(samples))
        chunk = samples[start:stop]
        sample_frames, sample_valid = ca_trace_frames(chunk, eps=eps)
        relative = chunk[:, :, None, :] - chunk[:, None, :, :]
        sample_local = np.einsum(
            "kjca,kijc->kija", sample_frames, relative, optimize=True
        )
        errors = np.linalg.norm(sample_local - reference_local[None], axis=-1)
        valid = sample_valid & reference_valid[None]
        result[start:stop] = np.where(
            valid[:, None, :], errors, np.nan
        ).transpose(0, 2, 1)
    return result


def pae_ca_frame_error(x_pred, x_true, eps=1e-8):
    """Directional C-alpha frame-aligned error comparable to AF3 PAE [L,L]."""
    x_pred = np.asarray(x_pred)
    x_true = np.asarray(x_true)
    if x_pred.shape != x_true.shape or x_pred.ndim != 2 or x_pred.shape[-1] != 3:
        raise ValueError(f"incompatible coordinate shapes: {x_pred.shape}, {x_true.shape}")
    pred_frames, pred_valid = ca_trace_frames(x_pred, eps=eps)
    true_frames, true_valid = ca_trace_frames(x_true, eps=eps)
    pred_relative = x_pred[:, None, :] - x_pred[None, :, :]
    true_relative = x_true[:, None, :] - x_true[None, :, :]
    pred_local = np.einsum("jca,ijc->ija", pred_frames, pred_relative, optimize=True)
    true_local = np.einsum("jca,ijc->ija", true_frames, true_relative, optimize=True)
    error = np.linalg.norm(pred_local - true_local, axis=-1)
    valid = pred_valid & true_valid
    # Internal construction is [measured residue, frame residue]; AF3 exports
    # [frame residue, measured residue].
    return np.where(valid[None, :], error, np.nan).T


def residue_lddt(x_pred, x_true, cutoff=15.0):
    pred_dist = np.linalg.norm(x_pred[:, None] - x_pred[None, :], axis=-1)
    true_dist = np.linalg.norm(x_true[:, None] - x_true[None, :], axis=-1)
    local = (true_dist < cutoff) & ~np.eye(len(x_true), dtype=bool)
    difference = np.abs(pred_dist - true_dist)
    pair_score = np.mean(
        [difference < threshold for threshold in (0.5, 1.0, 2.0, 4.0)], axis=0
    )
    count = local.sum(axis=1)
    return np.divide(
        (pair_score * local).sum(axis=1),
        count,
        out=np.full(len(x_true), np.nan),
        where=count > 0,
    )


def residue_soft_lddt_error(x_left, x_right, reference=None, cutoff=15.0):
    """Per-residue soft-lDDT error on a fixed, inference-available contact set."""
    reference = x_left if reference is None else np.asarray(reference)
    left_dist = np.linalg.norm(x_left[:, None] - x_left[None, :], axis=-1)
    right_dist = np.linalg.norm(x_right[:, None] - x_right[None, :], axis=-1)
    reference_dist = np.linalg.norm(
        reference[:, None] - reference[None, :], axis=-1
    )
    contacts = (reference_dist < cutoff) & ~np.eye(len(reference), dtype=bool)
    delta = left_dist - right_dist
    thresholds = np.asarray((0.5, 1.0, 2.0, 4.0), dtype=delta.dtype)
    pair_error = (
        1.0
        - np.exp(-(delta[..., None] ** 2) / (2.0 * thresholds**2))
    ).mean(axis=-1)
    count = contacts.sum(axis=-1)
    return np.divide(
        (pair_error * contacts).sum(axis=-1),
        count,
        out=np.full(len(reference), np.nan),
        where=count > 0,
    )


def point_prediction_summaries(
    coordinate_samples, x_af3, *, backbone_samples=None,
    backbone_reference=None, backbone_atom_mask=None,
):
    """Estimate C-alpha lDDT and exact N-CA-C-frame PAE."""
    coordinate_samples = np.asarray(coordinate_samples)
    x_af3 = np.asarray(x_af3)
    if coordinate_samples.ndim != 3 or coordinate_samples.shape[1:] != x_af3.shape:
        raise ValueError(
            f"incompatible sample/reference shapes: "
            f"{coordinate_samples.shape}, {x_af3.shape}"
        )
    sample_lddt_error, _ = lddt_error_profile(coordinate_samples, x_af3)
    pae = (
        _mean_backbone_pae(
            backbone_samples, backbone_reference, backbone_atom_mask,
        )
        if backbone_samples is not None
        else otd_pae_ca_frame(coordinate_samples, reference=x_af3)
    )
    return sample_lddt_error.mean(axis=0), pae


def _mean_backbone_pae(samples, reference, atom_mask, chunk_size=8):
    """Average exact backbone PAE without materialising every sample at once."""
    samples = np.asarray(samples)
    if len(samples) < 1 or chunk_size < 1:
        raise ValueError("Need at least one sample and a positive chunk_size")
    total = np.zeros((samples.shape[1], samples.shape[1]), dtype=np.float64)
    for start in range(0, len(samples), chunk_size):
        errors, _ = backbone_pae_matrix(
            samples[start:start + chunk_size],
            reference,
            atom_mask=atom_mask,
            array_module=np,
        )
        total += errors.sum(axis=0, dtype=np.float64)
    return total / len(samples)


def _mean_backbone_pae_af3(samples, reference, atom_mask, chunk_size=8):
    """Ensemble PAE expressed through the same 64 bin centres as AF3."""
    samples = np.asarray(samples)
    if len(samples) < 1 or chunk_size < 1:
        raise ValueError("Need at least one sample and a positive chunk_size")
    total = np.zeros((samples.shape[1], samples.shape[1]), dtype=np.float64)
    for start in range(0, len(samples), chunk_size):
        errors, _ = backbone_pae_matrix(
            samples[start:start + chunk_size], reference,
            atom_mask=atom_mask, array_module=np,
        )
        total += af3_binned_pae(errors).sum(axis=0, dtype=np.float64)
    return total / len(samples)


def _mean_backbone_lddt(
    samples,
    reference,
    atom_mask,
    atom_support,
    *,
    temperature=None,
    chunk_size=4,
):
    """Average backbone lDDT profiles with bounded host-memory usage."""
    samples = np.asarray(samples)
    if len(samples) < 1 or chunk_size < 1:
        raise ValueError("Need at least one sample and a positive chunk_size")
    atom_support = np.asarray(atom_support, dtype=bool)
    atom_count = np.maximum(atom_support.sum(axis=-1), 1)
    total = np.zeros(samples.shape[1], dtype=np.float64)
    for start in range(0, len(samples), chunk_size):
        profile, _ = backbone_lddt_error_profile(
            samples[start:start + chunk_size],
            reference,
            atom_mask=atom_mask,
            array_module=np,
        )
        support = np.broadcast_to(atom_support[None, ...], profile.shape)
        values = (
            np.where(support, profile, 0).sum(axis=-1) / atom_count[None]
        )
        total += values.sum(axis=0, dtype=np.float64)
        del profile, support, values
    return total / len(samples)


def backbone_pae_error(predicted, target, atom_mask=None, *, return_support=False):
    """Observed directional PAE in exact N-CA-C residue frames.

    Unsupported entries are represented as zero by ``backbone_pae_matrix`` for
    efficient array operations.  Callers computing statistics must therefore
    request and apply the support mask rather than treating those zeros as
    observations.
    """
    error, support = backbone_pae_matrix(
        target, predicted, atom_mask=atom_mask, array_module=np
    )
    return (error, support) if return_support else error


def dispersion_summaries(coordinate_samples, x_true):
    sample_distances = np.linalg.norm(
        coordinate_samples[:, :, None] - coordinate_samples[:, None, :], axis=-1
    )
    sample_count = len(coordinate_samples)
    pair_count = sample_count * (sample_count - 1) // 2
    if pair_count == 0:
        raise ValueError("at least two coordinate samples are required")
    epsilon_d_residue = np.zeros(coordinate_samples.shape[1])
    for left in range(sample_count - 1):
        epsilon_d_residue += np.linalg.norm(
            coordinate_samples[left] - coordinate_samples[left + 1:], axis=-1
        ).sum(axis=0, dtype=np.float64)
    epsilon_d_residue /= pair_count
    # Sum of absolute pair differences, computed exactly from sorted values:
    # sum_{i<j}|a_i-a_j| = sum_i (2*i-K+1)*a_(i).
    # Avoid K(K-1)/2 separate operations on each [L,L] distance matrix.
    sorted_distances = np.sort(sample_distances, axis=0)
    weights = 2.0 * np.arange(sample_count) - sample_count + 1.0
    epsilon_d_pair = np.einsum(
        "k,kij->ij", weights, sorted_distances, dtype=np.float64
    ) / pair_count
    true_distances = np.linalg.norm(x_true[:, None] - x_true[None, :], axis=-1)
    epsilon_f_residue = np.linalg.norm(
        coordinate_samples - x_true[None], axis=-1
    ).mean(axis=0)
    epsilon_f_pair = np.abs(sample_distances - true_distances[None]).mean(axis=0)
    return epsilon_d_residue, epsilon_d_pair, epsilon_f_residue, epsilon_f_pair


def _ensemble_absolute_error_terms(sample_values, target_values, mask):
    """First/second Energy Score statistics in one observable space."""
    samples = np.asarray(sample_values, dtype=np.float64)
    target = np.asarray(target_values, dtype=np.float64)
    valid = np.asarray(mask, dtype=bool) & np.isfinite(target)
    finite = np.isfinite(samples)
    count = finite.sum(axis=0)
    ordered = np.sort(np.where(finite, samples, np.inf), axis=0)
    rank = np.arange(len(samples)).reshape((-1,) + (1,) * target.ndim)
    coefficients = 2.0 * rank - count[None] + 1.0
    pair_sum = np.where(np.isfinite(ordered), ordered * coefficients, 0).sum(axis=0)
    pair_count = count * (count - 1) / 2.0
    epsilon_d = np.divide(
        pair_sum, pair_count, out=np.full_like(target, np.nan), where=pair_count > 0
    )
    epsilon_f = np.divide(
        np.where(finite, np.abs(samples - target[None]), 0).sum(axis=0),
        count,
        out=np.full_like(target, np.nan),
        where=count > 0,
    )
    valid &= (count >= 2) & np.isfinite(epsilon_d) & np.isfinite(epsilon_f)
    return epsilon_d, epsilon_f, valid


def _valid_values(left, right, mask):
    valid = mask & np.isfinite(left) & np.isfinite(right)
    return np.asarray(left)[valid], np.asarray(right)[valid]


def _rho(left, right, mask):
    left, right = _valid_values(left, right, mask)
    if len(left) <= 2 or np.ptp(left) == 0 or np.ptp(right) == 0:
        return np.nan
    return float(spearmanr(left, right).statistic)


def _pearson(left, right, mask):
    left, right = _valid_values(left, right, mask)
    if len(left) <= 2 or np.ptp(left) == 0 or np.ptp(right) == 0:
        return np.nan
    return float(pearsonr(left, right).statistic)


def _percentile_ranks(values):
    """Map one protein's finite values to [0, 1] ranks for pooled comparisons."""
    values = np.asarray(values)
    if not len(values):
        return values.astype(np.float64)
    return (rankdata(values, method="average") - 0.5) / len(values)


def _zscore(values):
    """Standardize one protein without allowing its scale to dominate pooling."""
    values = np.asarray(values, dtype=np.float64)
    standard_deviation = values.std()
    if standard_deviation <= 0:
        return np.full_like(values, np.nan)
    return (values - values.mean()) / standard_deviation


def _finite_distribution_summary(values):
    """Return stable summary statistics even when every correlation is undefined."""
    finite = np.asarray(values, dtype=float)
    finite = finite[np.isfinite(finite)]
    if not len(finite):
        return np.nan, np.nan, np.nan
    return float(finite.mean()), float(np.median(finite)), float(finite.std())


def evaluate_sample_directory(run_dir: str | Path):
    """Return pooled and macro metrics from the unchanged saved sample format."""
    run_dir = Path(run_dir)
    sample_paths = sorted((run_dir / "samples").glob("*.npz"))
    if not sample_paths:
        raise FileNotFoundError(f"no samples in {run_dir / 'samples'}")
    per_protein = []
    pooled = {
        name: [[], []]
        for name in (
            "otd_lddt",
            "otd_coordinate_vs_lddt",
            "otd_pae",
            "eps_df_residue",
            "eps_df_pair",
        )
    }
    for sample_path in _evaluation_progress(sample_paths):
        with np.load(sample_path) as archive:
            coordinate_samples = np.asarray(archive["coordinate_samples"])
            x_pred = np.asarray(archive["x_pred"])
            x_true = np.asarray(archive["x_true"])
        residue_error = 1.0 - residue_lddt(x_pred, x_true)
        pae_like_error = pae_ca_frame_error(x_pred, x_true)
        otd_lddt, otd_pae = point_prediction_summaries(
            coordinate_samples, x_pred
        )
        mean_coordinate_error = np.linalg.norm(
            coordinate_samples - x_pred[None], axis=-1
        ).mean(axis=0)
        eps_d_res, eps_d_pair, eps_f_res, eps_f_pair = dispersion_summaries(
            coordinate_samples, x_true
        )
        residue_mask = np.ones(len(x_pred), dtype=bool)
        pair_mask = ~np.eye(len(x_pred), dtype=bool)
        undirected_pair_mask = np.triu(pair_mask, k=1)
        estimates = (
            ("otd_lddt", otd_lddt, residue_error, residue_mask),
            (
                "otd_coordinate_vs_lddt",
                mean_coordinate_error,
                residue_error,
                residue_mask,
            ),
            ("otd_pae", otd_pae, pae_like_error, pair_mask),
            ("eps_df_residue", eps_d_res, eps_f_res, residue_mask),
            ("eps_df_pair", eps_d_pair, eps_f_pair, undirected_pair_mask),
        )
        row = {"protein_id": sample_path.stem.split("_", 1)[-1]}
        for name, estimate, truth, mask in estimates:
            row[name] = _rho(estimate, truth, mask)
            left, right = _valid_values(estimate, truth, mask)
            pooled[name][0].append(left)
            pooled[name][1].append(right)
        per_protein.append(row)

    pooled_rho = {
        name: float(spearmanr(np.concatenate(values[0]), np.concatenate(values[1])).statistic)
        for name, values in pooled.items()
    }
    macro_rho = {
        name: float(np.nanmean([row[name] for row in per_protein]))
        for name in pooled
    }
    return {
        "otd_lddt_pooled": pooled_rho["otd_lddt"],
        "otd_lddt_macro": macro_rho["otd_lddt"],
        "otd_coordinate_vs_lddt_pooled": pooled_rho["otd_coordinate_vs_lddt"],
        "otd_coordinate_vs_lddt_macro": macro_rho["otd_coordinate_vs_lddt"],
        "otd_pae_pooled": pooled_rho["otd_pae"],
        "otd_pae_macro": macro_rho["otd_pae"],
        "eps_df_residue": pooled_rho["eps_df_residue"],
        "eps_df_pair": pooled_rho["eps_df_pair"],
    }, per_protein


def write_per_protein_metrics(path, rows):
    with Path(path).open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)


def _sample_arrays(path, max_samples=None):
    with np.load(path) as archive:
        samples = np.asarray(archive["coordinate_samples"])
        x_pred = np.asarray(archive["x_pred"])
        x_true = np.asarray(archive["x_true"])
    if max_samples is not None:
        samples = samples[:max_samples]
    if len(samples) < 2:
        raise ValueError(f"at least two samples are required in {path}")
    return samples, x_pred, x_true


def _sample_backbone_arrays(path, max_samples=None):
    with np.load(path) as archive:
        if "backbone_samples" not in archive:
            return None
        samples = np.asarray(archive["backbone_samples"])
        if max_samples is not None:
            samples = samples[:max_samples]
        return samples, np.asarray(archive["backbone_pred"]), np.asarray(
            archive["backbone_true"]
        ), np.asarray(archive["backbone_atom_mask"], dtype=bool)


def _chain_sequence_and_plddt(path, chain_name):
    import gemmi

    chain = gemmi.read_structure(str(path))[0][chain_name]
    sequence, plddt = [], []
    for residue in chain.get_polymer():
        atom = residue.find_atom("CA", "*")
        if atom is None:
            continue
        info = gemmi.find_tabulated_residue(residue.name)
        sequence.append(
            info.one_letter_code.upper() if info.is_amino_acid() else "X"
        )
        plddt.append(atom.b_iso)
    return "".join(sequence), np.asarray(plddt)


def _af3_confidence(row, protein_id):
    predicted_sequence, plddt = _chain_sequence_and_plddt(
        row["prediction_cif"], row.get("pred_chain", "A")
    )
    target_sequence, _ = _chain_sequence_and_plddt(
        row["target_cif"], row["target_chain"]
    )
    _, predicted_indices = aligned_indices(target_sequence, predicted_sequence)
    confidence_path = Path(
        row.get("confidence_json")
        or Path(row["prediction_cif"]).with_name(
            f"{protein_id}_confidences.json"
        )
    )
    pae = np.asarray(json.loads(confidence_path.read_text())["pae"])
    return plddt[predicted_indices], pae[np.ix_(predicted_indices, predicted_indices)]


def evaluate_run(
    run_dir: str | Path,
    *,
    max_samples: int = 64,
    max_proteins: int | None = None,
    backend: str = "auto",
    save: bool = True,
    sample_subdir: str = "samples",
    output_suffix: str = "",
):
    """Evaluate one saved ensemble once and return compact calibration tables.

    AF3 confidence and its C-alpha-only hard lDDT/PAE analogues are evaluation
    targets only. OTD indicators are derived from the saved coordinate
    distribution and are not fitted in this routine.
    """
    run_dir = Path(run_dir)
    manifest_path = run_dir / "manifest.csv"
    manifest = {
        row["protein_id"]: row
        for row in csv.DictReader(manifest_path.open())
    }
    sample_directory = run_dir / sample_subdir
    sample_paths = sorted(sample_directory.glob("*.npz"))
    if max_proteins is not None:
        sample_paths = sample_paths[:max_proteins]
    if not sample_paths:
        raise FileNotFoundError(f"no samples in {sample_directory}")

    if backend not in {"auto", "gpu", "cpu"}:
        raise ValueError("backend must be 'auto', 'gpu', or 'cpu'")
    if backend == "cpu":
        use_gpu = False
    else:
        try:
            use_gpu = bool(jax.devices("gpu"))
        except RuntimeError:
            use_gpu = False
        if backend == "gpu" and not use_gpu:
            raise RuntimeError("GPU evaluation requested, but JAX found no GPU")

    metric_names = (
        "af3_lddt",
        "otd_lddt",
        "af3_pae",
        "otd_pae",
        "otd_pae_raw",
        "epsilon_df_residue",
        "epsilon_df_pair",
        "geometry_df_residue",
        "geometry_df_pair",
    )
    training_config_path = run_dir / "training_config.json"
    training_config = (json.loads(training_config_path.read_text())
                       if training_config_path.exists() else {})
    if output_suffix and not output_suffix.replace("_", "").isalnum():
        raise ValueError("output_suffix must contain only letters, numbers and underscores")
    suffix = f"_{output_suffix}" if output_suffix else ""
    artifact_directory = run_dir / f"evaluation_artifacts{suffix}"
    if save:
        artifact_directory.mkdir(parents=True, exist_ok=True)
    use_proxy = training_config.get("energy_distance") in (
        "residue_plddt_proxy", "coupled_plddt_proxy", "residue_confidence_proxy",
    )
    if use_proxy:
        metric_names += ("otd_plddt_proxy",)
    pooled = {name: [[], []] for name in metric_names}
    per_protein = []

    for sample_path in _evaluation_progress(sample_paths):
        protein_id = sample_path.stem.split("_", 1)[-1]
        samples, x_pred, x_true = _sample_arrays(sample_path, max_samples)
        backbone = _sample_backbone_arrays(sample_path, max_samples)
        native_plddt, native_pae = _af3_confidence(
            manifest[protein_id], protein_id
        )
        if len(native_plddt) != len(x_pred):
            raise ValueError(f"confidence alignment failed for {protein_id}")

        lddt_temperature = training_config.get("plddt_proxy_temperature", 0.05)
        ca_mask = (
            np.ones(len(x_pred), dtype=bool)
            if backbone is None else backbone[3][:, 1]
        )
        # AF3's exported CA pLDDT is evaluated against CA representatives and
        # its 15-A contact set is defined on the possible ground truth.
        observed_lddt, observed_lddt_active = ca_lddt_error_profile(
            x_pred, x_true, mask=ca_mask, array_module=np,
        )
        sample_lddt, sample_lddt_active = ca_lddt_error_profile(
            x_pred, samples, mask=ca_mask, array_module=np,
        )
        otd_lddt = sample_lddt.mean(axis=0)
        lddt_support = observed_lddt_active & sample_lddt_active.all(axis=0)
        if backbone is not None:
            observed_pair, pair_support = backbone_pae_error(
                backbone[1], backbone[2], backbone[3], return_support=True
            )
        else:
            observed_pair = pae_ca_frame_error(x_pred, x_true)
            pair_support = ~np.eye(len(x_pred), dtype=bool)

        if use_gpu:
            try:
                point = gpu_point_prediction_summaries(samples, x_pred)
                dispersion = gpu_dispersion_summaries(samples, x_true)
            except jax.errors.JaxRuntimeError as error:
                if backend == "gpu":
                    raise
                warnings.warn(
                    f"GPU evaluation failed for {protein_id} ({sample_subdir}); "
                    "continuing this evaluation on CPU. "
                    f"JAX: {str(error).splitlines()[0]}",
                    RuntimeWarning,
                    stacklevel=2,
                )
                use_gpu = False
        if use_gpu:
            otd_pae = point["otd_pae"]
            if backbone is not None:
                otd_pae = point_prediction_summaries(
                    samples, x_pred, backbone_samples=backbone[0],
                    backbone_reference=backbone[1], backbone_atom_mask=backbone[3],
                )[1]
            epsilon_d_residue = dispersion["epsilon_d_residue"]
            epsilon_d_pair = dispersion["epsilon_d_pair"]
            epsilon_f_residue = dispersion["epsilon_f_residue"]
            epsilon_f_pair = dispersion["epsilon_f_pair"]
        else:
            _, otd_pae = point_prediction_summaries(
                samples, x_pred, backbone_samples=None if backbone is None else backbone[0],
                backbone_reference=None if backbone is None else backbone[1],
                backbone_atom_mask=None if backbone is None else backbone[3],
            )
            (
                epsilon_d_residue,
                epsilon_d_pair,
                epsilon_f_residue,
                epsilon_f_pair,
            ) = dispersion_summaries(samples, x_true)

        otd_pae_raw = otd_pae
        if backbone is not None:
            otd_pae = _mean_backbone_pae_af3(
                backbone[0], backbone[1], backbone[3]
            )
        else:
            realised_pae = pae_ca_frame_sample_errors(samples, x_pred)
            otd_pae = af3_binned_pae(realised_pae).mean(axis=0)

        geometry_d_residue, geometry_f_residue = (
            epsilon_d_residue, epsilon_f_residue
        )
        geometry_d_pair, geometry_f_pair = epsilon_d_pair, epsilon_f_pair

        if backbone is not None:
            (lddt_d, lddt_f, lddt_valid), (pae_d, pae_f, pae_valid) = (
                backbone_es_observable_terms(
                    backbone[0], backbone[1], backbone[2], backbone[3],
                    temperature=lddt_temperature,
                    backend="gpu" if use_gpu else "cpu",
                )
            )
            epsilon_d_residue, epsilon_f_residue = lddt_d, lddt_f
            epsilon_d_pair, epsilon_f_pair = pae_d, pae_f
            residue_consistency_mask, pair_consistency_mask = lddt_valid, pae_valid
            residue_count = np.maximum(lddt_valid.sum(axis=-1), 1)
            artifact_residue_d = np.where(lddt_valid, lddt_d, 0).sum(axis=-1) / residue_count
            artifact_residue_f = np.where(lddt_valid, lddt_f, 0).sum(axis=-1) / residue_count
        else:
            residue_consistency_mask = np.ones(len(x_pred), dtype=bool)
            pair_consistency_mask = ~np.eye(len(x_pred), dtype=bool)
            artifact_residue_d, artifact_residue_f = epsilon_d_residue, epsilon_f_residue

        residue_mask = lddt_support
        # Exact backbone PAE is defined only when residue i has a valid N-CA-C
        # alignment frame and residue j has a valid measured C-alpha.  Do not
        # include unsupported entries, which are stored as zeros, in summary
        # correlations.
        pair_mask = pair_support
        metrics = (
            ("af3_lddt", 1.0 - native_plddt / 100.0, observed_lddt, residue_mask),
            ("otd_lddt", otd_lddt, observed_lddt, residue_mask),
            ("af3_pae", native_pae, observed_pair, pair_mask),
            ("otd_pae", otd_pae, observed_pair, pair_mask),
            ("otd_pae_raw", otd_pae_raw, observed_pair, pair_mask),
            (
                "epsilon_df_residue",
                epsilon_d_residue,
                epsilon_f_residue,
                residue_consistency_mask,
            ),
            ("epsilon_df_pair", epsilon_d_pair, epsilon_f_pair, pair_consistency_mask),
            (
                "geometry_df_residue",
                geometry_d_residue,
                geometry_f_residue,
                residue_mask,
            ),
            ("geometry_df_pair", geometry_d_pair, geometry_f_pair, pair_mask),
        )
        if use_proxy:
            proxy = lddt_error_profile(samples, x_pred)[0].mean(axis=0)
            metrics += (("otd_plddt_proxy", proxy, observed_lddt, residue_mask),)
        row = {
            "protein_id": protein_id,
            "length": len(x_pred),
            "samples": len(samples),
        }
        for name, estimate, target, mask in metrics:
            row[name] = _rho(estimate, target, mask)
            row[f"{name}_pearson"] = _pearson(estimate, target, mask)
            left, right = _valid_values(estimate, target, mask)
            row[f"{name}_prediction_mean"] = float(np.mean(left))
            row[f"{name}_target_mean"] = float(np.mean(right))
            pooled[name][0].append(left)
            pooled[name][1].append(right)
        if save:
            viewer_mean = (
                backbone[0].mean(axis=0)
                if backbone is not None
                else samples.mean(axis=0)[:, None, :]
            )
            viewer_reference = (
                backbone[1]
                if backbone is not None
                else x_pred[:, None, :]
            )
            viewer_mask = (
                backbone[3]
                if backbone is not None
                else np.ones((len(x_pred), 1), dtype=bool)
            )
            np.savez_compressed(
                artifact_directory / f"{protein_id}.npz",
                samples=np.asarray(len(samples), dtype=np.int32),
                mean_structure=np.asarray(viewer_mean, dtype=np.float32),
                reference_structure=np.asarray(viewer_reference, dtype=np.float32),
                atom_mask=np.asarray(viewer_mask, dtype=bool),
                otd_plddt=np.asarray(100.0 * (1.0 - otd_lddt), dtype=np.float32),
                otd_lddt_error=np.asarray(otd_lddt, dtype=np.float32),
                observed_lddt_error=np.asarray(observed_lddt, dtype=np.float32),
                residue_dispersion=np.asarray(artifact_residue_d, dtype=np.float32),
                residue_fit_error=np.asarray(artifact_residue_f, dtype=np.float32),
                geometry_residue_dispersion=np.asarray(geometry_d_residue, dtype=np.float32),
                geometry_residue_fit_error=np.asarray(geometry_f_residue, dtype=np.float32),
                af3_pae=np.asarray(native_pae, dtype=np.float32),
                otd_pae=np.asarray(otd_pae, dtype=np.float32),
                otd_pae_raw=np.asarray(otd_pae_raw, dtype=np.float32),
                pair_dispersion=np.asarray(epsilon_d_pair, dtype=np.float32),
                pair_fit_error=np.asarray(epsilon_f_pair, dtype=np.float32),
                geometry_pair_dispersion=np.asarray(geometry_d_pair, dtype=np.float32),
                geometry_pair_fit_error=np.asarray(geometry_f_pair, dtype=np.float32),
            )
        per_protein.append(row)

    summary = []
    for name in metric_names:
        correlations = np.asarray(
            [row[name] for row in per_protein], dtype=float
        )
        pearson_correlations = np.asarray(
            [row[f"{name}_pearson"] for row in per_protein], dtype=float
        )
        macro_rho, median_rho, correlation_sd = _finite_distribution_summary(
            correlations
        )
        macro_pearson, median_pearson, _ = _finite_distribution_summary(
            pearson_correlations
        )
        protein_prediction_means = np.asarray([
            row[f"{name}_prediction_mean"] for row in per_protein
        ])
        protein_target_means = np.asarray([
            row[f"{name}_target_mean"] for row in per_protein
        ])
        protein_mask = np.ones(len(per_protein), dtype=bool)
        pooled_left = np.concatenate(pooled[name][0])
        pooled_right = np.concatenate(pooled[name][1])
        normalized_rank_left = np.concatenate([
            _percentile_ranks(values) for values in pooled[name][0]
        ])
        normalized_rank_right = np.concatenate([
            _percentile_ranks(values) for values in pooled[name][1]
        ])
        normalized_z_left = np.concatenate([
            _zscore(values) for values in pooled[name][0]
        ])
        normalized_z_right = np.concatenate([
            _zscore(values) for values in pooled[name][1]
        ])
        summary.append(
            {
                "metric": name,
                "pooled_rho": _rho(
                    pooled_left, pooled_right, np.ones(len(pooled_left), dtype=bool),
                ),
                "normalized_pooled_rho": _rho(
                    normalized_rank_left,
                    normalized_rank_right,
                    np.ones(len(normalized_rank_left), dtype=bool),
                ),
                "macro_rho": macro_rho,
                "between_protein_rho": _rho(
                    protein_prediction_means, protein_target_means, protein_mask,
                ),
                "median_rho": median_rho,
                "between_protein_sd": correlation_sd,
                "positive_fraction": float(np.nanmean(correlations > 0)),
                "pooled_pearson": _pearson(
                    pooled_left, pooled_right, np.ones(len(pooled_left), dtype=bool),
                ),
                "normalized_pooled_pearson": _pearson(
                    normalized_z_left,
                    normalized_z_right,
                    np.ones(len(normalized_z_left), dtype=bool),
                ),
                "macro_pearson": macro_pearson,
                "between_protein_pearson": _pearson(
                    protein_prediction_means, protein_target_means, protein_mask,
                ),
                "median_pearson": median_pearson,
            }
        )

    if save:
        write_per_protein_metrics(
            run_dir / f"evaluation_per_protein{suffix}.csv", per_protein
        )
        with (run_dir / f"evaluation_summary{suffix}.csv").open("w", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=summary[0])
            writer.writeheader()
            writer.writerows(summary)
    return summary, per_protein


# GPU implementations live beside their NumPy counterparts so callers need a
# single evaluation module and can select a backend without changing imports.
def _pad_inputs(samples, reference, *, bucket_size=128):
    samples = np.asarray(samples, dtype=np.float32)
    reference = np.asarray(reference, dtype=np.float32)
    if samples.ndim != 3 or samples.shape[-1] != 3:
        raise ValueError(f"invalid sample shape: {samples.shape}")
    if reference.shape != samples.shape[1:]:
        raise ValueError(f"invalid reference shape: {reference.shape}")
    length = samples.shape[1]
    padded_length = max(bucket_size, ((length + bucket_size - 1) // bucket_size) * bucket_size)
    pad = padded_length - length
    return (
        np.pad(samples, ((0, 0), (0, pad), (0, 0))),
        np.pad(reference, ((0, pad), (0, 0))),
        np.arange(padded_length) < length,
        length,
    )


def _pad_backbone(samples, reference, target, atom_mask, *, bucket_size=128):
    length = reference.shape[0]
    padded = max(bucket_size, ((length + bucket_size - 1) // bucket_size) * bucket_size)
    residue_pad = padded - length
    return (
        np.pad(np.asarray(samples, np.float32), ((0, 0), (0, residue_pad), (0, 0), (0, 0))),
        np.pad(np.asarray(reference, np.float32), ((0, residue_pad), (0, 0), (0, 0))),
        np.pad(np.asarray(target, np.float32), ((0, residue_pad), (0, 0), (0, 0))),
        np.pad(np.asarray(atom_mask, bool), ((0, residue_pad), (0, 0))),
        length,
    )


@partial(jax.jit, static_argnames=("temperature",))
def _gpu_backbone_lddt_values(coordinates, reference, atom_mask, temperature):
    profile, active = backbone_lddt_error_profile(
        coordinates, reference, atom_mask=atom_mask,
        array_module=jnp,
    )
    return profile, active


@jax.jit
def _gpu_backbone_pae_values(coordinates, reference, atom_mask):
    return backbone_pae_matrix(
        coordinates, reference, atom_mask=atom_mask, array_module=jnp,
    )


def backbone_es_observable_terms(
    samples, reference, target, atom_mask, *, temperature=0.05,
    backend="cpu", lddt_chunk_size=4, pae_chunk_size=16,
):
    """Exact ES disagreement/fit terms for hard backbone lDDT and PAE."""
    samples, reference, target, atom_mask, length = _pad_backbone(
        samples, reference, target, atom_mask
    )
    use_gpu = backend == "gpu"
    device = _gpu_device() if use_gpu else None

    def lddt_values(coordinates):
        if use_gpu:
            values, active = _gpu_backbone_lddt_values(
                jax.device_put(coordinates, device),
                jax.device_put(reference, device),
                jax.device_put(atom_mask, device),
                temperature,
            )
            return np.asarray(values), np.asarray(active)
        profile, active = backbone_lddt_error_profile(
            coordinates, reference, atom_mask=atom_mask,
            array_module=np,
        )
        return profile, active

    def pae_values(coordinates):
        if use_gpu:
            values, support = _gpu_backbone_pae_values(
                jax.device_put(coordinates, device),
                jax.device_put(reference, device),
                jax.device_put(atom_mask, device),
            )
            return np.asarray(values), np.asarray(support)
        return backbone_pae_matrix(
            coordinates, reference, atom_mask=atom_mask, array_module=np,
        )

    target_lddt, target_lddt_active = lddt_values(target)
    sample_lddt = np.concatenate([
        lddt_values(samples[start:start + lddt_chunk_size])[0]
        for start in range(0, len(samples), lddt_chunk_size)
    ], axis=0)
    lddt_d, lddt_f, lddt_valid = _ensemble_absolute_error_terms(
        sample_lddt[:, :length], target_lddt[:length], target_lddt_active[:length]
    )

    target_pae, pae_support = pae_values(target)
    sample_pae = np.concatenate([
        pae_values(samples[start:start + pae_chunk_size])[0]
        for start in range(0, len(samples), pae_chunk_size)
    ], axis=0)
    pae_d, pae_f, pae_valid = _ensemble_absolute_error_terms(
        sample_pae[:, :length, :length],
        target_pae[:length, :length],
        pae_support[:length, :length],
    )
    return (lddt_d, lddt_f, lddt_valid), (pae_d, pae_f, pae_valid)


def _pair_distances(coordinates):
    delta = coordinates[..., :, None, :] - coordinates[..., None, :, :]
    return jnp.sqrt(jnp.maximum(jnp.sum(delta**2, axis=-1), 0))


@jax.jit
def _gpu_point_summaries(samples, reference, mask):
    pair_mask = mask[:, None] & mask[None, :]
    reference_distances = _pair_distances(reference)
    relative_reference = reference[:, None, :] - reference[None, :, :]
    mean_coordinate_error = jnp.mean(jnp.linalg.norm(samples - reference[None], axis=-1), axis=0)
    diagonal = jnp.eye(mask.shape[0], dtype=bool)

    def accumulate(state, sample):
        distance_total, pae_total, lddt_total = state
        sample_distances = _pair_distances(sample)
        distance_difference = jnp.abs(sample_distances - reference_distances)
        relative_sample = sample[:, None, :] - sample[None, :, :]
        pae = jnp.linalg.norm(relative_sample - relative_reference, axis=-1)
        local = (reference_distances < 15.0) & pair_mask & ~diagonal
        thresholds = jnp.asarray((0.5, 1.0, 2.0, 4.0), dtype=samples.dtype)
        scores = (1.0 - jnp.exp(
            -(distance_difference[..., None] ** 2) / (2.0 * thresholds**2)
        )).mean(axis=-1)
        count = local.sum(axis=-1)
        sample_lddt = jnp.where(
            count > 0, (scores * local).sum(axis=-1) / jnp.maximum(count, 1), jnp.nan
        )
        return (distance_total + distance_difference, pae_total + pae,
                lddt_total + sample_lddt), None

    initial = (jnp.zeros_like(reference_distances), jnp.zeros_like(reference_distances),
               jnp.zeros(mask.shape[0], dtype=samples.dtype))
    (distance_total, pae_total, lddt_total), _ = jax.lax.scan(accumulate, initial, samples)
    count = samples.shape[0]
    return (
        jnp.where(mask, lddt_total / count, jnp.nan),
        jnp.where(pair_mask, pae_total / count, jnp.nan),
        jnp.where(mask, mean_coordinate_error, jnp.nan),
        jnp.where(pair_mask, distance_total / count, jnp.nan),
    )


@jax.jit
def _gpu_dispersion_summaries(samples, target, mask):
    pair_mask = mask[:, None] & mask[None, :]
    sample_count = samples.shape[0]
    sample_distances = _pair_distances(samples)
    target_distances = _pair_distances(target)
    sorted_distances = jnp.sort(sample_distances, axis=0)
    ranks = jnp.arange(sample_count, dtype=samples.dtype)
    weights = 2.0 * ranks - sample_count + 1.0
    denominator = max(sample_count * (sample_count - 1) // 2, 1)
    epsilon_d_pair = jnp.einsum("k,kij->ij", weights, sorted_distances) / denominator
    left, right = jnp.triu_indices(sample_count, k=1)
    epsilon_d_residue = jnp.mean(jnp.linalg.norm(samples[left] - samples[right], axis=-1), axis=0)
    epsilon_f_residue = jnp.mean(jnp.linalg.norm(samples - target[None], axis=-1), axis=0)
    epsilon_f_pair = jnp.mean(jnp.abs(sample_distances - target_distances[None]), axis=0)
    return (
        jnp.where(mask, epsilon_d_residue, jnp.nan),
        jnp.where(pair_mask, epsilon_d_pair, jnp.nan),
        jnp.where(mask, epsilon_f_residue, jnp.nan),
        jnp.where(pair_mask, epsilon_f_pair, jnp.nan),
    )


def _gpu_ca_trace_frames(samples, mask, eps=1e-8):
    return _trace_frames(samples, mask, eps, jnp)


@partial(jax.jit, static_argnames=("pair_chunk_size",))
def _gpu_ca_frame_pae(samples, mask, pair_chunk_size=8):
    frames, frame_valid = _gpu_ca_trace_frames(samples, mask)
    relative = samples[:, :, None, :] - samples[:, None, :, :]
    local = jnp.einsum("kjca,kijc->kija", frames, relative)
    left, right = jnp.triu_indices(samples.shape[0], k=1)
    pair_count = left.shape[0]
    padding = (-pair_count) % pair_chunk_size
    left, right = jnp.pad(left, (0, padding)), jnp.pad(right, (0, padding))
    active = jnp.arange(left.shape[0]) < pair_count
    blocks = (left.reshape(-1, pair_chunk_size), right.reshape(-1, pair_chunk_size),
              active.reshape(-1, pair_chunk_size))

    def accumulate(state, block):
        total, count = state
        block_left, block_right, block_active = block
        valid = frame_valid[block_left] & frame_valid[block_right] & block_active[:, None]
        distance = jnp.linalg.norm(local[block_left] - local[block_right], axis=-1)
        return (total + jnp.where(valid[:, None, :], distance, 0).sum(axis=0),
                count + valid.sum(axis=0)), None

    initial = (jnp.zeros((samples.shape[1], samples.shape[1]), dtype=samples.dtype),
               jnp.zeros(samples.shape[1], dtype=jnp.int32))
    (total, count), _ = jax.lax.scan(accumulate, initial, blocks)
    return jnp.where(count[None] > 0, total / jnp.maximum(count[None], 1), jnp.nan)


def _gpu_device():
    devices = jax.devices("gpu")
    if not devices:
        raise RuntimeError("GPU evaluation requested, but JAX found no GPU")
    return devices[0]


def gpu_point_prediction_summaries(coordinate_samples, reference):
    """Estimate AF3 point-prediction error with JAX on a GPU."""
    device = _gpu_device()
    coordinate_samples = np.asarray(coordinate_samples)
    reference = np.asarray(reference)
    if coordinate_samples.ndim != 3 or coordinate_samples.shape[1:] != reference.shape:
        raise ValueError(
            f"incompatible sample/reference shapes: "
            f"{coordinate_samples.shape}, {reference.shape}"
        )
    samples, padded_reference, mask, length = _pad_inputs(
        coordinate_samples, reference
    )
    outputs = _gpu_point_summaries(
        *(jax.device_put(value, device) for value in (samples, padded_reference, mask))
    )
    arrays = [np.asarray(value) for value in outputs]
    return {"otd_lddt_uncertainty": arrays[0][:length],
            "otd_pae": otd_pae_ca_frame(
                coordinate_samples, reference=reference
            ),
            "mean_coordinate_error": arrays[2][:length],
            "mean_distance_error": arrays[3][:length, :length]}


def gpu_dispersion_summaries(coordinate_samples, target):
    """Compute ensemble dispersion and observed error with JAX on a GPU."""
    device = _gpu_device()
    samples, target, mask, length = _pad_inputs(coordinate_samples, target)
    outputs = _gpu_dispersion_summaries(*(jax.device_put(value, device) for value in (samples, target, mask)))
    arrays = [np.asarray(value) for value in outputs]
    return {"epsilon_d_residue": arrays[0][:length],
            "epsilon_d_pair": arrays[1][:length, :length],
            "epsilon_f_residue": arrays[2][:length],
            "epsilon_f_pair": arrays[3][:length, :length]}


def gpu_otd_pae_ca_frame(coordinate_samples, pair_chunk_size=8):
    """Compute local-frame OTD-PAE with JAX on a GPU."""
    device = _gpu_device()
    samples = np.asarray(coordinate_samples, dtype=np.float32)
    samples, _, mask, length = _pad_inputs(samples, np.zeros(samples.shape[1:], dtype=np.float32))
    result = _gpu_ca_frame_pae(jax.device_put(samples, device), jax.device_put(mask, device),
                               pair_chunk_size=pair_chunk_size)
    return np.asarray(result)[:length, :length].T


def main():
    parser = argparse.ArgumentParser(
        description="Evaluate a saved test ensemble and persist dashboard artifacts."
    )
    parser.add_argument("run_dir", type=Path)
    parser.add_argument("--max-samples", type=int, default=128)
    parser.add_argument("--backend", choices=("auto", "gpu", "cpu"), default="auto")
    parser.add_argument("--sample-subdir", default="samples")
    parser.add_argument("--output-suffix", default="")
    arguments = parser.parse_args()
    evaluate_run(
        arguments.run_dir,
        max_samples=arguments.max_samples,
        backend=arguments.backend,
        save=True,
        sample_subdir=arguments.sample_subdir,
        output_suffix=arguments.output_suffix,
    )


if __name__ == "__main__":
    main()
