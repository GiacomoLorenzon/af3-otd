"""Shared preparation and calibration for held-out test notebooks."""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
from scipy.stats import spearmanr

from af3_otd.geometry.confidence import (
    backbone_lddt_threshold_profile,
    backbone_pae_matrix,
    lddt_proxy_profile,
)
from af3_otd.geometry.evaluation import (
    pae_ca_frame_error,
    pae_ca_frame_sample_errors,
)


def prepare_test_samples(
    run_dir,
    *,
    num_samples=128,
    expected_proteins=50,
    generate_missing=True,
    checkpoint="best",
):
    """Require all test proteins, keeping best and last ensembles separate."""
    sample_directories = {
        "best": "samples",
        "best_pae_macro": "samples_pae_macro",
        "last": "samples_last",
    }
    if checkpoint not in sample_directories:
        raise ValueError("checkpoint must be 'best', 'best_pae_macro' or 'last'")
    sample_subdir = sample_directories[checkpoint]
    run_dir = Path(run_dir)
    with (run_dir / "manifest.csv").open() as handle:
        rows = list(csv.DictReader(handle))
    expected = [row["protein_id"] for row in rows if row["split"] == "test"]
    if len(expected) != expected_proteins or len(set(expected)) != len(expected):
        raise ValueError(
            f"Expected {expected_proteins} unique test proteins, got {len(expected)}"
        )
    checkpoint_path = run_dir / f"{checkpoint}_params.msgpack"
    if not checkpoint_path.is_file():
        raise FileNotFoundError(checkpoint_path)

    def inspect():
        paths = sorted((run_dir / sample_subdir).glob("*.npz"))
        ids = [path.stem.split("_", 1)[-1] for path in paths]
        unexpected = set(ids) - set(expected)
        if unexpected or len(ids) != len(set(ids)):
            raise ValueError(f"Unexpected or duplicate proteins in test samples: {ids}")
        complete = set(ids) == set(expected)
        for path in paths:
            with np.load(path) as archive:
                complete &= len(archive["coordinate_samples"]) >= num_samples
        return paths, complete

    paths, complete = inspect()
    if not complete:
        if not generate_missing:
            raise FileNotFoundError("Test ensembles are missing or incomplete")
        from af3_otd.training.run import generate_test_samples

        generate_test_samples(run_dir, num_samples, checkpoint)
        paths, complete = inspect()
    if not complete:
        raise RuntimeError(
            "Sampling did not produce the full test set; inspect loader errors."
        )
    print(
        f"TEST: {len(paths)} proteins, K={num_samples}, checkpoint={checkpoint_path.name}"
    )
    return paths


def test_calibration(sample_paths, *, num_samples=128):
    """Compute calibration from test ensembles, never validation_objective.csv."""
    levels = np.arange(0.50, 1.00, 0.05)
    coverage, ranks, scales, errors = [], [], [], []
    residue_count = 0
    pooled_counts = np.zeros_like(levels)
    for path in sample_paths:
        with np.load(path) as archive:
            samples = np.asarray(archive["coordinate_samples"][:num_samples])
            target = np.asarray(archive["x_true"])
        centre = samples.mean(axis=0)
        radii = np.linalg.norm(samples - centre[None], axis=-1)
        observed = np.linalg.norm(target - centre, axis=-1)
        quantiles = np.quantile(radii, levels, axis=0, method="higher")
        covered = observed[None] <= quantiles
        coverage.append(covered.mean(axis=1))
        pooled_counts += covered.sum(axis=1)
        residue_count += len(target)
        ranks.extend(
            (
                (radii < observed[None]).sum(axis=0)
                + 0.5 * (radii == observed[None]).sum(axis=0)
            )
            / len(samples)
        )
        scales.extend(radii.mean(axis=0))
        errors.extend(observed)
    if not coverage:
        raise ValueError("No test ensembles")
    coverage = np.asarray(coverage)
    protein_ece = np.abs(coverage - levels).mean(axis=1)
    pit_counts, _ = np.histogram(ranks, bins=np.linspace(0.0, 1.0, 11))
    return {
        "split": "test",
        "test_proteins": len(sample_paths),
        "test_residues": residue_count,
        "macro_ece": float(protein_ece.mean()),
        "aggregate_ece": float(np.abs(coverage.mean(axis=0) - levels).mean()),
        "mean_signed_coverage_error": float((coverage.mean(axis=0) - levels).mean()),
        "pooled_ece": float(np.abs(pooled_counts / residue_count - levels).mean()),
        "median_protein_ece": float(np.median(protein_ece)),
        "p90_protein_ece": float(np.quantile(protein_ece, 0.9)),
        "max_protein_ece": float(protein_ece.max()),
        "radial_pit_ece": float(np.abs(pit_counts / pit_counts.sum() - 0.1).mean()),
        "radial_scale_error_rho": float(spearmanr(scales, errors).statistic),
    }


def coverage_curves(sample_paths, *, num_samples=128, seed=0):
    """Coverage curves with protein-bootstrap confidence intervals."""
    levels = np.arange(0.50, 1.00, 0.05)
    by_protein = []
    pooled = np.zeros_like(levels)
    residue_count = 0
    for path in sample_paths:
        with np.load(path) as archive:
            samples = archive["coordinate_samples"][:num_samples]
            target = archive["x_true"]
        centre = samples.mean(axis=0)
        radii = np.linalg.norm(samples - centre[None], axis=-1)
        target_radii = np.linalg.norm(target - centre, axis=-1)
        covered = target_radii[None] <= np.quantile(
            radii, levels, axis=0, method="higher"
        )
        by_protein.append(covered.mean(axis=1))
        pooled += covered.sum(axis=1)
        residue_count += len(target)
    if not by_protein:
        raise ValueError("No test ensembles")
    by_protein = np.asarray(by_protein)
    rng = np.random.default_rng(seed)
    indices = rng.integers(0, len(by_protein), size=(2000, len(by_protein)))
    low, high = np.quantile(by_protein[indices].mean(axis=1), (0.025, 0.975), axis=0)
    return {
        "levels": levels,
        "by_protein": by_protein,
        "macro": by_protein.mean(axis=0),
        "pooled": pooled / residue_count,
        "protein_ece": np.abs(by_protein - levels).mean(axis=1),
        "ci_low": low,
        "ci_high": high,
    }


def _observable_curve(sample_values, target_values, mask, levels):
    """Quantile coverage and PIT for one protein and one scalar observable."""
    sample_values = np.asarray(sample_values, dtype=np.float64)
    target_values = np.asarray(target_values, dtype=np.float64)
    finite = np.isfinite(sample_values)
    count = finite.sum(axis=0)
    valid = np.asarray(mask, dtype=bool) & np.isfinite(target_values) & (count >= 2)
    flat_samples = sample_values[:, valid]
    flat_targets = target_values[valid]
    quantiles = np.nanquantile(flat_samples, levels, axis=0, method="higher")
    covered = flat_targets[None] <= quantiles
    less = ((flat_samples < flat_targets[None]) & np.isfinite(flat_samples)).sum(axis=0)
    equal = ((flat_samples == flat_targets[None]) & np.isfinite(flat_samples)).sum(
        axis=0
    )
    pit = (less + 0.5 * equal) / np.isfinite(flat_samples).sum(axis=0)
    return covered, pit


def hard_lddt_error_profile(coordinates, reference, cutoff=15.0):
    """Hard four-threshold lDDT error on contacts fixed by the AF3 reference."""
    coordinates = np.asarray(coordinates)
    reference = np.asarray(reference)
    squeeze = coordinates.ndim == 2
    samples = coordinates[None] if squeeze else coordinates
    reference_distances = np.linalg.norm(
        reference[:, None] - reference[None, :],
        axis=-1,
    )
    contacts = (reference_distances < cutoff) & ~np.eye(len(reference), dtype=bool)
    count = contacts.sum(axis=-1)
    thresholds = np.asarray((0.5, 1.0, 2.0, 4.0))
    profiles = []
    for sample in samples:
        distances = np.linalg.norm(sample[:, None] - sample[None, :], axis=-1)
        pair_error = (
            np.abs(distances - reference_distances)[..., None] >= thresholds
        ).mean(axis=-1)
        profiles.append(
            np.divide(
                (pair_error * contacts).sum(axis=-1),
                count,
                out=np.full(len(reference), np.nan),
                where=count > 0,
            )
        )
    profiles = np.asarray(profiles)
    return (profiles[0] if squeeze else profiles), count > 0


def observable_calibration(
    sample_paths, *, num_samples=128, seed=0, plddt_proxy_temperature=0.1
):
    """Calibrate the actual soft-lDDT proxy and directional PAE observables.

    Both ensemble members and experimental target are transformed with the
    identical observable.  The lDDT result is explicitly a fixed-contact,
    soft-lDDT proxy; it must not be reported as native AF3 pLDDT calibration.
    """
    levels = np.arange(0.05, 1.00, 0.05)
    collected = {
        name: {"coverage": [], "pit": [], "counts": np.zeros_like(levels), "units": 0}
        for name in ("soft_lddt_error", "hard_lddt_error", "directional_pae")
    }
    diagnostics = []
    for path in sample_paths:
        with np.load(path) as archive:
            samples = np.asarray(archive["coordinate_samples"][:num_samples])
            reference = np.asarray(archive["x_pred"])
            target = np.asarray(archive["x_true"])
            backbone = (
                np.asarray(archive["backbone_samples"][:num_samples]),
                np.asarray(archive["backbone_pred"]),
                np.asarray(archive["backbone_true"]),
                np.asarray(archive["backbone_atom_mask"], dtype=bool),
            ) if "backbone_samples" in archive else None

        if backbone is None:
            lddt_samples, lddt_support = lddt_proxy_profile(
                samples, reference, temperature=plddt_proxy_temperature,
            )
            lddt_target, target_support = lddt_proxy_profile(
                target, reference, temperature=plddt_proxy_temperature,
            )
            lddt_mask = lddt_support[0] & target_support
        else:
            sample_profile, sample_active = backbone_lddt_threshold_profile(
                backbone[0], backbone[1], atom_mask=backbone[3],
                temperature=plddt_proxy_temperature,
            )
            target_profile, target_active = backbone_lddt_threshold_profile(
                backbone[2], backbone[1], atom_mask=backbone[3],
                temperature=plddt_proxy_temperature,
            )
            lddt_samples = sample_profile.mean(axis=-1)
            lddt_target = target_profile.mean(axis=-1)
            lddt_mask = sample_active[0] & target_active
        lddt_covered, lddt_pit = _observable_curve(
            lddt_samples, lddt_target, lddt_mask, levels
        )
        hard_samples, hard_support = hard_lddt_error_profile(samples, reference)
        hard_target, _ = hard_lddt_error_profile(target, reference)
        hard_covered, hard_pit = _observable_curve(
            hard_samples,
            hard_target,
            hard_support,
            levels,
        )

        if backbone is None:
            pae_samples = pae_ca_frame_sample_errors(samples, reference)
            pae_target = pae_ca_frame_error(reference, target)
        else:
            pae_samples = backbone_pae_matrix(backbone[0], backbone[1], atom_mask=backbone[3])[0]
            pae_target = backbone_pae_matrix(backbone[2], backbone[1], atom_mask=backbone[3])[0]
        pair_mask = ~np.eye(len(target), dtype=bool)
        pae_covered, pae_pit = _observable_curve(
            pae_samples, pae_target, pair_mask, levels
        )
        diagnostics.append(
            {
                "protein_id": Path(path).stem.split("_", 1)[-1],
                "soft_lddt": _observable_moments(
                    lddt_samples,
                    lddt_target,
                    lddt_mask,
                ),
                "directional_pae": _observable_moments(
                    pae_samples,
                    pae_target,
                    pair_mask,
                ),
            }
        )
        for name, covered, pit in (
            ("soft_lddt_error", lddt_covered, lddt_pit),
            ("hard_lddt_error", hard_covered, hard_pit),
            ("directional_pae", pae_covered, pae_pit),
        ):
            if covered.shape[1] == 0:
                continue
            item = collected[name]
            item["coverage"].append(covered.mean(axis=1))
            item["pit"].append(pit)
            item["counts"] += covered.sum(axis=1)
            item["units"] += covered.shape[1]

    rng = np.random.default_rng(seed)
    results = {}
    for name, item in collected.items():
        if not item["coverage"]:
            raise ValueError(f"No valid {name} observations")
        by_protein = np.asarray(item["coverage"])
        indices = rng.integers(0, len(by_protein), size=(2000, len(by_protein)))
        low, high = np.quantile(
            by_protein[indices].mean(axis=1), (0.025, 0.975), axis=0
        )
        pit = np.concatenate(item["pit"])
        pit_counts, _ = np.histogram(pit, bins=np.linspace(0.0, 1.0, 11))
        protein_ece = np.abs(by_protein - levels).mean(axis=1)
        results[name] = {
            "levels": levels,
            "by_protein": by_protein,
            "macro": by_protein.mean(axis=0),
            "pooled": item["counts"] / item["units"],
            "protein_ece": protein_ece,
            "ci_low": low,
            "ci_high": high,
            "macro_ece": float(protein_ece.mean()),
            "pooled_ece": float(np.abs(item["counts"] / item["units"] - levels).mean()),
            "pit_ece": float(np.abs(pit_counts / pit_counts.sum() - 0.1).mean()),
            "unit_count": int(item["units"]),
            "pit_counts": pit_counts,
        }
    results["diagnostics"] = diagnostics
    return results


def _observable_moments(sample_values, target_values, mask, minimum_scale=1e-6):
    """Return standardised errors and metric-matched internal consistency."""
    samples = np.asarray(sample_values, dtype=np.float64)
    target = np.asarray(target_values, dtype=np.float64)
    finite = np.isfinite(samples)
    count = finite.sum(axis=0)
    valid = np.asarray(mask, dtype=bool) & np.isfinite(target) & (count >= 2)

    mean = np.divide(
        np.where(finite, samples, 0.0).sum(axis=0),
        count,
        out=np.full_like(target, np.nan),
        where=count > 0,
    )
    centred = np.where(finite, samples - mean[None], 0.0)
    scale = np.sqrt(
        np.divide(
            np.sum(centred**2, axis=0),
            count - 1,
            out=np.full_like(target, np.nan),
            where=count > 1,
        )
    )
    z_valid = valid & (scale > minimum_scale)
    z = (target[z_valid] - mean[z_valid]) / scale[z_valid]

    ordered = np.sort(np.where(finite, samples, np.inf), axis=0)
    rank = np.arange(samples.shape[0]).reshape((-1,) + (1,) * target.ndim)
    coefficients = 2.0 * rank - count[None] + 1.0
    pair_sum = np.where(np.isfinite(ordered), ordered * coefficients, 0.0).sum(axis=0)
    pair_count = count * (count - 1) / 2.0
    error_d = np.divide(
        pair_sum,
        pair_count,
        out=np.full_like(target, np.nan),
        where=pair_count > 0,
    )
    error_f = np.divide(
        np.where(finite, np.abs(samples - target[None]), 0.0).sum(axis=0),
        count,
        out=np.full_like(target, np.nan),
        where=count > 0,
    )
    consistency_mask = valid & np.isfinite(error_d) & np.isfinite(error_f)
    if consistency_mask.sum() < 3:
        consistency = np.nan
    else:
        left, right = error_d[consistency_mask], error_f[consistency_mask]
        consistency = (
            np.nan
            if np.ptp(left) == 0 or np.ptp(right) == 0
            else float(spearmanr(left, right).statistic)
        )
    return {
        "z_mean": float(np.mean(z)) if len(z) else np.nan,
        "z_variance": float(np.var(z)) if len(z) else np.nan,
        "z_second_moment": float(np.mean(z**2)) if len(z) else np.nan,
        "standardised_units": int(len(z)),
        "consistency_rho": consistency,
        "consistency_units": int(consistency_mask.sum()),
    }


def observable_diagnostics(
    sample_paths, *, num_samples=128, plddt_proxy_temperature=0.1
):
    """Diagnose bias, dispersion and internal consistency in observable space.

    ``error_D`` is the mean absolute difference between two ensemble members;
    ``error_F`` is the mean absolute difference between a member and the
    experimental observation. Their rank correlation is computed separately
    for fixed-contact soft-lDDT and exact N-CA-C-frame PAE when backbone
    samples are available. Legacy C-alpha runs retain their approximation.
    """
    records = []
    for path in sample_paths:
        with np.load(path) as archive:
            samples = np.asarray(archive["coordinate_samples"][:num_samples])
            reference = np.asarray(archive["x_pred"])
            target = np.asarray(archive["x_true"])
            backbone = (
                np.asarray(archive["backbone_samples"][:num_samples]),
                np.asarray(archive["backbone_pred"]),
                np.asarray(archive["backbone_true"]),
                np.asarray(archive["backbone_atom_mask"], dtype=bool),
            ) if "backbone_samples" in archive else None

        if backbone is None:
            lddt_samples, lddt_support = lddt_proxy_profile(
                samples, reference, temperature=plddt_proxy_temperature,
            )
            lddt_target, target_support = lddt_proxy_profile(
                target, reference, temperature=plddt_proxy_temperature,
            )
            lddt_mask = lddt_support[0] & target_support
        else:
            sample_profile, sample_active = backbone_lddt_threshold_profile(
                backbone[0], backbone[1], atom_mask=backbone[3],
                temperature=plddt_proxy_temperature,
            )
            target_profile, target_active = backbone_lddt_threshold_profile(
                backbone[2], backbone[1], atom_mask=backbone[3],
                temperature=plddt_proxy_temperature,
            )
            lddt_samples = sample_profile.mean(axis=-1)
            lddt_target = target_profile.mean(axis=-1)
            lddt_mask = sample_active[0] & target_active
        if backbone is None:
            pae_samples = pae_ca_frame_sample_errors(samples, reference)
            pae_target = pae_ca_frame_error(reference, target)
        else:
            pae_samples = backbone_pae_matrix(backbone[0], backbone[1], atom_mask=backbone[3])[0]
            pae_target = backbone_pae_matrix(backbone[2], backbone[1], atom_mask=backbone[3])[0]
        records.append(
            {
                "protein_id": Path(path).stem.split("_", 1)[-1],
                "soft_lddt": _observable_moments(
                    lddt_samples,
                    lddt_target,
                    lddt_mask,
                ),
                "directional_pae": _observable_moments(
                    pae_samples,
                    pae_target,
                    ~np.eye(len(target), dtype=bool),
                ),
            }
        )
    if not records:
        raise ValueError("No test ensembles")
    return records


def evaluate_checkpoint_comparison(
    run_dir,
    *,
    num_samples=128,
    expected_proteins=50,
    generate_missing=True,
    backend="auto",
    save=True,
):
    """Evaluate best and last on the same complete test set, without selection."""
    from af3_otd.geometry.evaluation import evaluate_run, write_per_protein_metrics

    run_dir = Path(run_dir)
    results = {}
    missing = [
        run_dir / f"{checkpoint}_params.msgpack"
        for checkpoint in ("best", "last")
        if not (run_dir / f"{checkpoint}_params.msgpack").is_file()
    ]
    if missing:
        raise FileNotFoundError(
            f"Training must finish before comparing checkpoints; missing: {missing}"
        )
    for checkpoint in ("best", "last"):
        paths = prepare_test_samples(
            run_dir,
            num_samples=num_samples,
            expected_proteins=expected_proteins,
            generate_missing=generate_missing,
            checkpoint=checkpoint,
        )
        if results:
            best_by_id = {
                p.stem.split("_", 1)[-1]: p for p in results["best"]["sample_paths"]
            }
            for path in paths:
                protein_id = path.stem.split("_", 1)[-1]
                with np.load(best_by_id[protein_id]) as best, np.load(path) as last:
                    for key in ("x_pred", "x_true"):
                        if best[key].shape != last[key].shape or not np.allclose(
                            best[key], last[key]
                        ):
                            raise ValueError(
                                f"Different {key} for {protein_id} between checkpoints"
                            )
        subdir = "samples" if checkpoint == "best" else "samples_last"
        summary, per_protein = evaluate_run(
            run_dir,
            max_samples=num_samples,
            backend=backend,
            save=False,
            sample_subdir=subdir,
        )
        if len(per_protein) != expected_proteins:
            raise RuntimeError(
                f"Expected {expected_proteins} proteins for {checkpoint}"
            )
        calibration = test_calibration(paths, num_samples=num_samples)
        calibration["checkpoint"] = checkpoint
        results[checkpoint] = {
            "sample_paths": paths,
            "summary": summary,
            "per_protein": per_protein,
            "calibration": calibration,
            "coverage": coverage_curves(paths, num_samples=num_samples),
        }
        if save:
            prefix = f"test_{checkpoint}"
            write_per_protein_metrics(
                run_dir / f"{prefix}_evaluation_per_protein.csv", per_protein
            )
            for name, records in (
                (f"{prefix}_evaluation_summary.csv", summary),
                (f"{prefix}_calibration.csv", [calibration]),
            ):
                with (run_dir / name).open("w", newline="") as handle:
                    writer = csv.DictWriter(handle, fieldnames=records[0])
                    writer.writeheader()
                    writer.writerows(records)
    if save:
        records = [
            {"checkpoint": checkpoint, **row}
            for checkpoint, result in results.items()
            for row in result["summary"]
        ]
        for name, rows in (
            ("test_checkpoint_comparison.csv", records),
            (
                "test_checkpoint_calibration_comparison.csv",
                [result["calibration"] for result in results.values()],
            ),
        ):
            with (run_dir / name).open("w", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=rows[0])
                writer.writeheader()
                writer.writerows(rows)
    return results


def evaluate_k_stability(
    run_dir,
    *,
    sample_sizes=(8, 16, 32, 64, 128),
    backend="auto",
    sample_subdir="samples",
    max_proteins=None,
    save=True,
):
    """Measure evaluation stability as the ensemble size ``K`` increases.

    Evaluations use nested prefixes of the saved ensemble, so changes between
    consecutive values of K are attributable only to adding samples.  The
    largest requested K is used as the finite-sample reference.  No regular
    evaluation artefacts are overwritten.
    """
    from af3_otd.geometry.evaluation import evaluate_run

    run_dir = Path(run_dir)
    sample_sizes = tuple(int(value) for value in sample_sizes)
    if not sample_sizes or any(value < 2 for value in sample_sizes):
        raise ValueError("sample_sizes must contain integers >= 2")
    if tuple(sorted(set(sample_sizes))) != sample_sizes:
        raise ValueError("sample_sizes must be strictly increasing")

    sample_paths = sorted((run_dir / sample_subdir).glob("*.npz"))
    if max_proteins is not None:
        sample_paths = sample_paths[:max_proteins]
    if not sample_paths:
        raise FileNotFoundError(f"no samples in {run_dir / sample_subdir}")
    available = []
    for path in sample_paths:
        with np.load(path) as archive:
            available.append(len(archive["coordinate_samples"]))
    if sample_sizes[-1] > min(available):
        raise ValueError(
            f"K={sample_sizes[-1]} requested, but the smallest ensemble has "
            f"only {min(available)} samples"
        )

    summaries = {}
    for sample_count in sample_sizes:
        summary, _ = evaluate_run(
            run_dir,
            max_samples=sample_count,
            max_proteins=max_proteins,
            backend=backend,
            save=False,
            sample_subdir=sample_subdir,
        )
        summaries[sample_count] = {row["metric"]: row for row in summary}

    reference_k = sample_sizes[-1]
    reference = summaries[reference_k]
    fields = (
        "pooled_rho",
        "normalized_pooled_rho",
        "macro_rho",
        "between_protein_rho",
    )
    rows = []
    for sample_count in sample_sizes:
        if summaries[sample_count].keys() != reference.keys():
            raise RuntimeError("evaluation metrics changed between K values")
        for metric, values in summaries[sample_count].items():
            row = {"K": sample_count, "reference_K": reference_k, "metric": metric}
            for field in fields:
                value = float(values[field])
                reference_value = float(reference[metric][field])
                row[field] = value
                row[f"abs_delta_{field}"] = abs(value - reference_value)
            rows.append(row)

    if save:
        path = run_dir / f"{sample_subdir}_k_stability.csv"
        with path.open("w", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)
    return rows
