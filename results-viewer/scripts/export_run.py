#!/usr/bin/env python3
"""Export a model-agnostic static dashboard dataset from one OTD run."""
from __future__ import annotations

import csv
import json
import hashlib
import sys
from pathlib import Path

import numpy as np
import gemmi

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def safe_json(payload):
    def clean(value):
        if isinstance(value, float) and not np.isfinite(value):
            return None
        if isinstance(value, dict):
            return {key: clean(item) for key, item in value.items()}
        if isinstance(value, list):
            return [clean(item) for item in value]
        return value
    return json.dumps(clean(payload), separators=(",", ":"), allow_nan=False)


def csv_rows(path: Path) -> list[dict[str, object]]:
    if not path.is_file():
        return []
    rows = []
    for row in csv.DictReader(path.open()):
        converted = {}
        for key, value in row.items():
            if key == "protein_id":
                converted[key] = value
                continue
            try:
                converted[key] = float(value)
            except (TypeError, ValueError):
                converted[key] = value
        rows.append(converted)
    return rows


def downsample_matrix(matrix: np.ndarray, limit: int = 192) -> list[list[float]]:
    step = max(1, int(np.ceil(len(matrix) / limit)))
    values = np.asarray(matrix[::step, ::step], dtype=np.float32)
    values = np.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0)
    return values.round(3).tolist()


def training_losses(run_dir: Path) -> dict[str, object] | None:
    """Validation loss components at the selected best and last epochs."""
    history = csv_rows(run_dir / "train_log.csv")
    if not history:
        return None
    config_path = run_dir / "training_config.json"
    config = json.loads(config_path.read_text()) if config_path.is_file() else {}
    best = min(history, key=lambda row: float(row["validation_scoring_objective"]))
    last = history[-1]
    definitions = (
        ("Coordinate Energy Score", "validation_multiscale_coordinate_es", config.get("lambda_coordinate_score", 0.0)),
        ("Full-field Mehler", "validation_mehler_kernel_score", config.get("lambda_full_kernel", 0.0)),
        ("Local-distance Mehler", "validation_local_distance_mehler_score", config.get("lambda_local_distance", 0.0)),
        ("Pair-frame Mehler", "validation_pair_frame_mehler_score", config.get("lambda_pair_frame", 0.0)),
        ("Backbone geometry", "validation_backbone_geometry_mae", config.get("lambda_backbone_geometry", 0.0)),
        ("Joint soft-LDDT ES", "validation_joint_soft_lddt_es", config.get("lambda_joint_lddt_es", 0.0)),
        ("Joint pAE ES", "validation_joint_pae_es", config.get("lambda_joint_pae_es", 0.0)),
        ("Pair pAE CRPS", "validation_pair_pae_crps", config.get("lambda_pair_pae_crps", 0.0)),
        ("Backbone geometry CRPS", "validation_backbone_geometry_crps", config.get("lambda_backbone_geometry", 0.0)),
        ("Global soft-LDDT CRPS", "validation_global_soft_lddt_crps", config.get("lambda_global_lddt_crps", 0.0)),
        ("Residue soft-LDDT CRPS", "validation_soft_lddt_crps", config.get("lambda_residue_lddt_crps", 0.0)),
        ("Log-error soft-LDDT CRPS", "validation_log_soft_lddt_crps", config.get("lambda_log_lddt_crps", 0.0)),
        ("Kinetic penalty", "validation_kinetic", config.get("lambda_kinetic", 0.0)),
    )
    rows = []
    for label, key, coefficient in definitions:
        if not coefficient or key not in best or key not in last:
            continue
        rows.append({
            "label": label,
            "coefficient": coefficient,
            "best": float(best[key]),
            "last": float(last[key]),
            "best_weighted": coefficient * float(best[key]),
            "last_weighted": coefficient * float(last[key]),
            "history": [
                {
                    "epoch": int(item["epoch"]),
                    "train": coefficient * float(item[key.removeprefix("validation_")]),
                    "validation": coefficient * float(item[key]),
                }
                for item in history
                if key in item and key.removeprefix("validation_") in item
            ],
        })
    return {
        "best_epoch": int(best["epoch"]),
        "last_epoch": int(last["epoch"]),
        "rows": rows,
        "best_total": float(best["validation_scoring_objective"]),
        "last_total": float(last["validation_scoring_objective"]),
        "history": [
            {
                "epoch": int(item["epoch"]),
                "train": float(item["scoring_objective"]),
                "validation": float(item["validation_scoring_objective"]),
            }
            for item in history
        ],
    }


def dataset_structure(row: dict[str, str]) -> str | None:
    """Share native AF3 backbone structures across model/checkpoint exports."""
    source = Path(row.get("prediction_cif", ""))
    if not source.is_absolute():
        source = PROJECT_ROOT / source
    if not source.is_file():
        return None
    chain_id = row.get("pred_chain", "A")
    identity = f"{source.resolve()}:{source.stat().st_mtime_ns}:{chain_id}"
    name = hashlib.sha256(identity.encode()).hexdigest()[:24] + ".pdb"
    directory = Path(__file__).resolve().parents[1] / "public/data/structures/af3"
    output = directory / name
    if not output.exists():
        try:
            chain = gemmi.read_structure(str(source))[0][chain_id]
            coordinates, masks, names = [], [], []
            for residue in chain.get_polymer():
                if residue.find_atom("CA", "*") is None:
                    continue
                atoms, present = [], []
                for atom_name in ("N", "CA", "C", "O"):
                    atom = residue.find_atom(atom_name, "*")
                    atoms.append([atom.pos.x, atom.pos.y, atom.pos.z] if atom else [0., 0., 0.])
                    present.append(atom is not None)
                coordinates.append(atoms)
                masks.append(present)
                names.append(residue.name[:3].upper())
            if not coordinates:
                return None
            directory.mkdir(parents=True, exist_ok=True)
            write_pdb(output, np.asarray(coordinates), np.asarray(masks), names)
        except (OSError, RuntimeError, ValueError, IndexError, KeyError):
            return None
    return f"/data/structures/af3/{name}"


def model_configuration(run_dir: Path) -> dict[str, object]:
    path = run_dir / "training_config.json"
    if not path.is_file():
        return {}
    config = json.loads(path.read_text())
    config = {**config, **config.get("model", {})}
    keys = (
        "architecture", "hidden_dim", "node_dim", "edge_dim", "latent_dim",
        "otd_latent_dim", "decoder_layers", "transformer_blocks", "attention_heads",
        "flow_steps", "dropout_probability", "backbone_atoms", "local_graph_neighbors",
        "long_range_graph_neighbors", "spatial_cutoff", "training_samples",
        "validation_samples", "evaluation_samples", "epochs", "learning_rate",
        "loss", "seed", "excluded_training_ids", "encoder_layers", "af3_direct_features", "flow_width", "flow_depth",
    )
    result = {key: config[key] for key in keys if key in config}
    checkpoint = run_dir / "last_params.msgpack"
    if checkpoint.is_file():
        from flax import serialization
        def count(tree):
            if isinstance(tree, dict):
                return sum(count(value) for value in tree.values())
            if isinstance(tree, (list, tuple)):
                return sum(count(value) for value in tree)
            return int(np.size(tree))
        result["parameter_count"] = count(serialization.msgpack_restore(checkpoint.read_bytes()))
    return result


def dataset_statistics(run_dir: Path) -> dict[str, list[dict[str, object]]]:
    """Export non-sensitive scalar manifest statistics grouped by split."""
    result: dict[str, list[dict[str, object]]] = {
        "train": [], "validation": [], "test": [],
    }
    config_path = run_dir / "training_config.json"
    config = json.loads(config_path.read_text()) if config_path.is_file() else {}
    for row in csv.DictReader((run_dir / "manifest.csv").open()):
        split = row.get("split", "")
        if split not in result:
            continue
        try:
            resolution = float(row["resolution_angstrom"])
        except (KeyError, TypeError, ValueError):
            resolution = None
        result[split].append({
            "protein_id": row.get("protein_id", ""),
            "length": len(row.get("sequence", "")),
            "resolution_angstrom": resolution,
            "experimental_method": row.get("experimental_method", ""),
            "structure": dataset_structure(row),
            "excluded_from_training": row.get("protein_id") in config.get("excluded_training_ids", []),
        })
    return result


def validation_history(run_dir: Path) -> list[dict[str, float | int]]:
    """Curated epoch-level validation diagnostics from the training log."""
    result = []
    for row in csv_rows(run_dir / "train_log.csv"):
        item: dict[str, float | int] = {"epoch": int(row["epoch"])}
        for key, value in row.items():
            if key.startswith("validation_") and isinstance(value, (int, float)) and np.isfinite(value):
                item[key.removeprefix("validation_")] = float(value)
        result.append(item)
    return result


def aligned_residue_names(manifest_row: dict[str, str], af3_ca: np.ndarray) -> list[str]:
    """Match exported coordinates to real AF3 polymer residue names."""
    prediction_path = Path(manifest_row["prediction_cif"])
    if not prediction_path.is_absolute():
        prediction_path = PROJECT_ROOT / prediction_path
    structure = gemmi.read_structure(str(prediction_path))
    chain = structure[0][manifest_row.get("pred_chain", "A")]
    residues, coordinates = [], []
    for residue in chain.get_polymer():
        atom = residue.find_atom("CA", "*")
        if atom is not None:
            residues.append(residue.name[:3].upper())
            coordinates.append([atom.pos.x, atom.pos.y, atom.pos.z])
    coordinates = np.asarray(coordinates, dtype=np.float32)
    names = []
    for point in af3_ca:
        index = int(np.argmin(np.sum((coordinates - point) ** 2, axis=-1)))
        names.append(residues[index])
    return names


def write_pdb(
    path: Path,
    models: np.ndarray,
    atom_mask: np.ndarray | None = None,
    residue_names: list[str] | None = None,
    b_factors: np.ndarray | None = None,
) -> None:
    """Write each model as a separate chain for simultaneous Mol* display."""
    models = np.asarray(models, dtype=np.float32)
    if models.ndim == 3:
        models = models[None]
    atom_names = ("N", "CA", "C", "O") if models.shape[-2] == 4 else ("CA",)
    if atom_mask is None:
        atom_mask = np.ones(models.shape[-3:-1], dtype=bool)
    atom_mask = np.asarray(atom_mask, dtype=bool)
    residue_names = residue_names or ["UNK"] * models.shape[-3]
    b_factors = np.zeros(models.shape[-3], dtype=np.float32) if b_factors is None else np.asarray(b_factors)
    chains = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    lines, serial = [], 1
    for model_index, coordinates in enumerate(models):
        chain = chains[model_index % len(chains)]
        for residue_index, residue in enumerate(coordinates, 1):
            residue_name = residue_names[residue_index - 1]
            for atom_index, (atom_name, xyz) in enumerate(zip(atom_names, residue)):
                if not atom_mask[residue_index - 1, atom_index]:
                    continue
                element = atom_name[0]
                lines.append(
                    f"ATOM  {serial:5d} {atom_name:^4s} {residue_name:>3s} {chain}{residue_index:4d}    "
                    f"{xyz[0]:8.3f}{xyz[1]:8.3f}{xyz[2]:8.3f}  1.00{b_factors[residue_index - 1]:6.2f}          {element:>2s}"
                )
                serial = serial % 99999 + 1
        lines.append("TER")
    lines.append("END")
    path.write_text("\n".join(lines) + "\n")


def confidence_variants(run_dir):
    for split in ("validation", "test"):
        for summary in sorted((run_dir / f"{split}_evaluations").glob("*/confidence_summary.json")):
            folder = summary.parent
            count = json.loads(summary.read_text())["proteins"]
            if count and len(list((folder / "confidence_artifacts").glob("*.npz"))) == count:
                yield f"{split}_{folder.name}", folder


def confidence_values(folder, row, metrics, artifact):
    from af3_otd.io.data import backbone_chain, aligned_indices

    sequence, coords, mask = backbone_chain(PROJECT_ROOT / row["prediction_cif"], row["pred_chain"])
    target, _, _ = backbone_chain(PROJECT_ROOT / row["target_cif"], row["target_chain"])
    _, indices = aligned_indices(target, sequence)
    reference = coords[indices]
    if len(reference) != len(artifact["otd_plddt"]):
        raise ValueError(f"Confidence alignment mismatch for {row['protein_id']}")
    sample_path = folder / "samples" / f"00_{row['protein_id']}.npz"
    mean = reference
    if sample_path.exists():
        with np.load(sample_path) as samples:
            mean = samples["backbone_samples"].mean(axis=0)
    for model in ("af3", "otd"):
        for name, source in (("lddt", "plddt"), ("pae", "pae")):
            key = f"{model}_{name}"
            prefix = f"{model}_{source}"
            metrics[key] = metrics[prefix + "_rho"]
            metrics[key + "_pearson"] = metrics[prefix + "_pearson"]
            for field, column in (("prediction", prefix + "_mean"), ("target", source + "_observed_mean")):
                value = metrics[column]
                metrics[f"{key}_{field}_mean"] = 1 - value / 100 if name == "lddt" else value
    artifact.update(mean_structure=mean, reference_structure=reference, atom_mask=mask[indices],
                    samples=metrics["samples"], has_mean=sample_path.exists(),
                    observed_lddt_error=1 - artifact["observed_plddt"] / 100,
                    otd_lddt_error=1 - artifact["otd_plddt"] / 100)


def export_checkpoint(run_dir: Path, checkpoint: str, suffix: str) -> tuple[str, int]:
    root = Path(__file__).resolve().parents[1]
    model_id = run_dir.name
    dataset_id = model_id if checkpoint == "best" else f"{model_id}--{checkpoint}"
    data_root = root / "public" / "data"
    output = data_root / "models" / dataset_id
    proteins_dir = output / "proteins"
    structures_dir = output / "structures"
    proteins_dir.mkdir(parents=True, exist_ok=True)
    structures_dir.mkdir(parents=True, exist_ok=True)

    manifest = {row["protein_id"]: row for row in csv.DictReader((run_dir / "manifest.csv").open())}
    evaluation = {
        row["protein_id"]: row
        for row in csv_rows(run_dir / f"evaluation_per_protein{suffix}.csv")
    }
    summary = csv_rows(run_dir / f"evaluation_summary{suffix}.csv")
    artifact_dir = run_dir / f"evaluation_artifacts{suffix}"

    folder = suffix if isinstance(suffix, Path) else None
    if folder:
        sys.path.insert(0, str(PROJECT_ROOT / "src"))
        artifact_dir = folder / "confidence_artifacts"
        evaluation = {r["protein_id"]: r for r in csv_rows(folder / "confidence_per_protein.csv")}
        scores = json.loads((folder / "confidence_summary.json").read_text())
        summary = [{"metric": f"{model}_{name}", "macro_rho": scores[source][model]["rho"]}
                   for model in ("af3", "otd") for name, source in (("lddt", "plddt"), ("pae", "pae"))]
    index_rows = []
    for artifact_path in sorted(artifact_dir.glob("*.npz")):
        protein_id = artifact_path.stem
        with np.load(artifact_path) as artifact:
            values = {name: np.asarray(artifact[name]) for name in artifact.files}
        if folder:
            confidence_values(folder, manifest[protein_id], evaluation[protein_id], values)
        mean_structure = values["mean_structure"]
        viewer_mask = values["atom_mask"]
        length = len(mean_structure)
        reference_structure = values["reference_structure"]
        af3 = reference_structure[
            :, 1 if reference_structure.shape[-2] == 4 else 0
        ]
        metrics = evaluation.get(protein_id, {})
        residue_names = aligned_residue_names(manifest[protein_id], af3)
        mean_name = f"{protein_id}-mean.pdb"
        confidence_name = f"{protein_id}-otd-plddt.pdb"
        error_name = f"{protein_id}-observed-error.pdb"
        write_pdb(
            structures_dir / mean_name, mean_structure, viewer_mask, residue_names
        )
        write_pdb(
            structures_dir / confidence_name, mean_structure, viewer_mask,
            residue_names, values["otd_plddt"],
        )
        # Mol*'s uncertainty palette interprets a high B-factor as high
        # confidence. Store 100 - error so high realised error is shown red.
        write_pdb(
            structures_dir / error_name, mean_structure, viewer_mask,
            residue_names, 100.0 * (1.0 - values["observed_lddt_error"]),
        )
        payload = {
            "schema_version": 1,
            "id": protein_id,
            "has_mean": values.get("has_mean", True),
            "length": length,
            "samples": int(values["samples"]),
            "metrics": {key: value for key, value in metrics.items() if key != "protein_id"},
            "files": {
                "af3": dataset_structure(manifest[protein_id]),
                "mean": f"/data/models/{dataset_id}/structures/{mean_name}",
                "otd_plddt": f"/data/models/{dataset_id}/structures/{confidence_name}",
                "observed_error": f"/data/models/{dataset_id}/structures/{error_name}",
            },
            "profiles": {
                "otd_plddt": values["otd_plddt"].round(3).tolist(),
                "otd_lddt_error": values["otd_lddt_error"].round(5).tolist(),
                "observed_lddt_error": values["observed_lddt_error"].round(5).tolist(),
                "residue_dispersion": values["residue_dispersion"].round(4).tolist() if "residue_dispersion" in values else None,
                "residue_fit_error": values["residue_fit_error"].round(4).tolist() if "residue_fit_error" in values else None,
            },
            "matrices": {
                "af3_pae": downsample_matrix(values["af3_pae"]),
                "otd_pae": downsample_matrix(values["otd_pae"]),
                "pair_dispersion": downsample_matrix(values["pair_dispersion"]) if "pair_dispersion" in values else None,
                "pair_fit_error": downsample_matrix(values["pair_fit_error"]) if "pair_fit_error" in values else None,
            },
        }
        (proteins_dir / f"{protein_id}.json").write_text(safe_json(payload))
        index_rows.append({
            "id": protein_id,
            "length": length,
            "samples": int(values["samples"]),
            "metrics": payload["metrics"],
        })

    index = {
        "schema_version": 1,
        "proteins": index_rows,
        "summary": summary,
        "training_losses": training_losses(run_dir),
        "dataset_statistics": dataset_statistics(run_dir),
        "validation_history": validation_history(run_dir),
        "model_configuration": model_configuration(run_dir),
    }
    output.mkdir(parents=True, exist_ok=True)
    (output / "index.json").write_text(safe_json(index))
    return dataset_id, len(index_rows)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: npm run ingest -- ../runs/<run-directory>")
    run_dir = Path(sys.argv[1]).resolve()
    if not run_dir.is_dir():
        raise SystemExit(f"run directory not found: {run_dir}")
    variants = [
        (checkpoint, suffix) for checkpoint, suffix in (("best", ""), ("last", "_last"))
        if (run_dir / f"evaluation_artifacts{suffix}").is_dir()
        and (run_dir / f"evaluation_per_protein{suffix}.csv").is_file()
        and (run_dir / f"evaluation_summary{suffix}.csv").is_file()
    ]
    variants.extend(confidence_variants(run_dir))
    if not variants:
        raise SystemExit("evaluation artifacts are missing; run evaluation first")

    exported = [export_checkpoint(run_dir, checkpoint, suffix) for checkpoint, suffix in variants]
    root = Path(__file__).resolve().parents[1]
    registry_path = root / "public" / "data" / "models" / "index.json"
    registry = json.loads(registry_path.read_text()) if registry_path.is_file() else {"models": []}
    models = [entry for entry in registry.get("models", []) if entry.get("id") != run_dir.name]
    checkpoints = [
        {"id": checkpoint, "label": checkpoint.replace("_", " ").title(),
         "base": f"/data/models/{dataset_id}"}
        for (checkpoint, _), (dataset_id, _) in zip(variants, exported)
    ]
    models.append({"id": run_dir.name, "label": run_dir.name,
                   "base": checkpoints[0]["base"], "checkpoints": checkpoints})
    models.sort(key=lambda entry: entry["label"])
    registry_path.write_text(json.dumps({"schema_version": 1, "models": models}, separators=(",", ":")))
    detail = ", ".join(f"{checkpoint}: {count}" for (checkpoint, _), (_, count) in zip(variants, exported))
    print(f"exported {run_dir.name} checkpoints ({detail})")


if __name__ == "__main__":
    main()
