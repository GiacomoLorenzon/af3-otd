"""C-alpha trace diagnostics; not an all-atom stereochemical validation."""
from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from af3_otd.io.data import aligned_indices, ca_chain, aligned_backbone_mask


DEFAULT_THRESHOLDS = {
    "bond_low": 3.5, "bond_high": 4.1,
    "gross_bond_low": 2.5, "gross_bond_high": 4.5,
    "clash_distance": 2.5,
    "angle_low": 60.0, "angle_high": 160.0,
}


def aligned_trace_topology(row, length):
    """Fixed backbone support excluding alignment gaps and numbering breaks."""
    target_sequence, _ = ca_chain(row["target_cif"], row["target_chain"])
    predicted_sequence, _ = ca_chain(row["prediction_cif"], row.get("pred_chain", "A"))
    target_indices, predicted_indices = aligned_indices(target_sequence, predicted_sequence)
    if len(predicted_indices) != length:
        raise ValueError("Saved samples do not match the manifest alignment")

    bonds = aligned_backbone_mask(row, target_indices, predicted_indices)
    return bonds, predicted_indices


def ca_trace_geometry(coordinates, *, bond_mask=None, sequence_positions=None, thresholds=None):
    """Return per-structure metrics and arrays for one or many C-alpha traces.

    Bands are transparent screening heuristics, not MolProbity/CaBLAM scores.
    Short cis-peptide C-alpha spacings can legitimately leave the trans band.
    Virtual torsions are descriptive; no Ramachandran/chirality verdict is made.
    """
    limits = {**DEFAULT_THRESHOLDS, **(thresholds or {})}
    if not (0 < limits["gross_bond_low"] <= limits["bond_low"]
            < limits["bond_high"] <= limits["gross_bond_high"]):
        raise ValueError("Invalid bond thresholds")
    if limits["clash_distance"] <= 0 or not 0 <= limits["angle_low"] < limits["angle_high"] <= 180:
        raise ValueError("Invalid clash/angle thresholds")
    xyz = np.asarray(coordinates, dtype=float)
    if xyz.ndim == 2:
        xyz = xyz[None]
    if xyz.ndim != 3 or xyz.shape[-1] != 3 or xyz.shape[1] < 4:
        raise ValueError("Expected [K,L,3] or [L,3], L >= 4")
    count, length, _ = xyz.shape
    bonds_valid = np.ones(length - 1, dtype=bool) if bond_mask is None else np.asarray(bond_mask, bool)
    positions = np.arange(length) if sequence_positions is None else np.asarray(sequence_positions)
    if bonds_valid.shape != (length - 1,) or positions.shape != (length,):
        raise ValueError("Topology shape mismatch")
    if not np.all(np.diff(positions) > 0):
        raise ValueError("Sequence positions must be strictly increasing")
    bonds = np.linalg.norm(np.diff(xyz, axis=1), axis=-1)
    angle_support = bonds_valid[:-1] & bonds_valid[1:]
    left = xyz[:, :-2] - xyz[:, 1:-1]
    right = xyz[:, 2:] - xyz[:, 1:-1]
    denominator = np.linalg.norm(left, axis=-1) * np.linalg.norm(right, axis=-1)
    cosine = np.sum(left * right, axis=-1) / np.maximum(denominator, 1e-12)
    angles = np.where(denominator > 1e-12, np.degrees(np.arccos(np.clip(cosine, -1, 1))), np.nan)
    torsion_support = bonds_valid[:-2] & bonds_valid[1:-1] & bonds_valid[2:]
    b0 = xyz[:, :-3] - xyz[:, 1:-2]
    b1 = xyz[:, 2:-1] - xyz[:, 1:-2]
    b2 = xyz[:, 3:] - xyz[:, 2:-1]
    b1 = b1 / np.maximum(np.linalg.norm(b1, axis=-1, keepdims=True), 1e-12)
    v = b0 - np.sum(b0 * b1, axis=-1, keepdims=True) * b1
    w = b2 - np.sum(b2 * b1, axis=-1, keepdims=True) * b1
    torsions = np.degrees(np.arctan2(np.sum(np.cross(b1, v) * w, axis=-1), np.sum(v * w, axis=-1)))
    torsions = np.where((np.linalg.norm(v, axis=-1) > 1e-8)
                        & (np.linalg.norm(w, axis=-1) > 1e-8), torsions, np.nan)
    pair_left, pair_right = np.triu_indices(length, k=1)
    nonlocal_pairs = (positions[pair_right] - positions[pair_left]) > 2
    pair_count = int(nonlocal_pairs.sum())
    records, clash_pairs = [], []
    for index, trace in enumerate(xyz):
        finite = bool(np.isfinite(trace).all())
        distances = bonds[index, bonds_valid]
        selected_angles = angles[index, angle_support]
        finite_bonds = np.isfinite(distances)
        finite_angles = np.isfinite(selected_angles)
        pairs = np.empty((0, 2), dtype=int)
        if finite:
            pairs = cKDTree(trace).query_pairs(limits["clash_distance"], output_type="ndarray")
            if len(pairs):
                keep = (positions[pairs[:, 1]] - positions[pairs[:, 0]]) > 2
                keep &= np.linalg.norm(trace[pairs[:, 0]] - trace[pairs[:, 1]], axis=-1) < limits["clash_distance"]
                pairs = pairs[keep]
        clash_pairs.append(pairs)
        def fraction(flags, support):
            return float(np.mean(flags[support])) if np.any(support) else float("nan")
        severe = (distances < limits["gross_bond_low"]) | (distances > limits["gross_bond_high"])
        centre = trace.mean(axis=0)
        records.append({
            "sample": index, "residues": length,
            "backbone_links": int(bonds_valid.sum()),
            "excluded_links": int((~bonds_valid).sum()),
            "nonlocal_pairs": pair_count,
            "nonfinite_fraction": float((~np.isfinite(trace).all(axis=-1)).mean()),
            "trans_band_outlier_fraction": fraction((distances < limits["bond_low"])
                                                     | (distances > limits["bond_high"]), finite_bonds),
            "gross_bond_outlier_fraction": fraction(severe, finite_bonds),
            "bond_min": float(np.min(distances[finite_bonds])) if finite_bonds.any() else float("nan"),
            "bond_median": float(np.median(distances[finite_bonds])) if finite_bonds.any() else float("nan"),
            "bond_max": float(np.max(distances[finite_bonds])) if finite_bonds.any() else float("nan"),
            "angle_screen_outlier_fraction": fraction((selected_angles < limits["angle_low"])
                                                      | (selected_angles > limits["angle_high"]), finite_angles),
            "degenerate_angle_fraction": float((~finite_angles).mean()) if len(selected_angles) else float("nan"),
            "clash_count": len(pairs) if finite else float("nan"),
            "clashes_per_100_residues": 100 * len(pairs) / length if finite else float("nan"),
            "clash_pair_fraction": len(pairs) / pair_count if finite and pair_count else float("nan"),
            "radius_gyration": float(np.sqrt(np.mean(np.sum((trace - centre) ** 2, axis=-1)))),
            "gross_geometry_flag": int(not finite or np.any(severe[finite_bonds]) or bool(len(pairs))),
        })
    return {"records": records, "bonds": bonds[:, bonds_valid],
            "angles": angles[:, angle_support], "torsions": torsions[:, torsion_support],
            "bond_indices": np.flatnonzero(bonds_valid), "clash_pairs": clash_pairs,
            "thresholds": limits}


def audit_run_geometry(run_dir, *, num_samples=128, expected_proteins=50, thresholds=None, save=True):
    """Audit AF3, experiment, best and last, with equal protein weighting."""
    run_dir = Path(run_dir)
    with (run_dir / "manifest.csv").open() as handle:
        manifest = {row["protein_id"]: row for row in csv.DictReader(handle) if row["split"] == "test"}
    if len(manifest) != expected_proteins:
        raise ValueError(f"Expected {expected_proteins} test proteins")
    paths = {}
    for label, subdir in (("best", "samples"), ("last", "samples_last")):
        files = sorted((run_dir / subdir).glob("*.npz"))
        paths[label] = {path.stem.split("_", 1)[-1]: path for path in files}
        if set(paths[label]) != set(manifest) or len(files) != expected_proteins:
            raise ValueError(f"Incomplete or unexpected test proteins in {subdir}")
    records, per_protein = [], []
    for protein_id, row in manifest.items():
        arrays = {}
        for label in ("best", "last"):
            with np.load(paths[label][protein_id]) as archive:
                if len(archive["coordinate_samples"]) < num_samples:
                    raise ValueError(f"Insufficient samples for {protein_id}: {label}")
                arrays[label] = np.asarray(archive["coordinate_samples"][:num_samples])
                pred, target = archive["x_pred"], archive["x_true"]
                if label == "best":
                    arrays["AF3"], arrays["Experiment"] = pred, target
                elif not (np.allclose(pred, arrays["AF3"]) and np.allclose(target, arrays["Experiment"])):
                    raise ValueError(f"Different references for {protein_id}")
        bonds, positions = aligned_trace_topology(row, len(arrays["AF3"]))
        af3_rg = np.sqrt(np.mean(np.sum((arrays["AF3"] - arrays["AF3"].mean(axis=0)) ** 2, axis=-1)))
        for label in ("AF3", "Experiment", "best", "last"):
            result = ca_trace_geometry(arrays[label], bond_mask=bonds,
                                       sequence_positions=positions, thresholds=thresholds)
            for record in result["records"]:
                record.update(protein_id=protein_id, source=label)
                record["rg_ratio_to_af3"] = record["radius_gyration"] / af3_rg if af3_rg > 0 else float("nan")
                records.append(record)
            metric_keys = [key for key in result["records"][0] if key not in ("sample", "protein_id", "source")]
            averaged = {key: float(np.mean([record[key] for record in result["records"]])) for key in metric_keys}
            per_protein.append({"protein_id": protein_id, "source": label,
                                "samples": len(result["records"]), **averaged})
    summary = []
    for label in ("AF3", "Experiment", "best", "last"):
        group = [row for row in per_protein if row["source"] == label]
        summary.append({"source": label, "proteins": len(group),
                        **{key: float(np.mean([r[key] for r in group])) for key in metric_keys}})
    if save:
        for filename, rows in (("test_geometry_per_sample.csv", records),
                               ("test_geometry_per_protein.csv", per_protein),
                               ("test_geometry_summary.csv", summary)):
            with (run_dir / filename).open("w", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=rows[0])
                writer.writeheader()
                writer.writerows(rows)
    return {"summary": summary, "per_protein": per_protein, "per_sample": records,
            "paths": paths, "thresholds": {**DEFAULT_THRESHOLDS, **(thresholds or {})}}
