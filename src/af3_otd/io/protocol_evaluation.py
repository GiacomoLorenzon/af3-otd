"""Protocol-level evaluation of joint OTD distance-error ensembles."""

from __future__ import annotations

from pathlib import Path

import numpy as np


def _distance_field(coordinates, eps=1e-6):
    coordinates = np.asarray(coordinates, dtype=np.float64)
    distances = np.linalg.norm(
        coordinates[..., :, None, :] - coordinates[..., None, :, :], axis=-1
    )
    return np.log(np.maximum(distances, eps))


def _fields(path, num_samples, max_pairs, rng):
    with np.load(path) as archive:
        samples = np.asarray(archive["coordinate_samples"][:num_samples])
        prediction = np.asarray(archive["x_pred"])
        target = np.asarray(archive["x_true"])
    length = len(target)
    left, right = np.triu_indices(length, k=2)
    if len(left) > max_pairs:
        selected = rng.choice(len(left), max_pairs, replace=False)
        left, right = left[selected], right[selected]
    reference = _distance_field(prediction)
    observed = (_distance_field(target) - reference)[left, right]
    sampled = (_distance_field(samples) - reference)[..., left, right]
    return sampled, observed, np.abs(right - left)


def _binned_calibration(probability, outcome, bins=10):
    edges = np.linspace(0.0, 1.0, bins + 1)
    index = np.minimum(np.digitize(probability, edges) - 1, bins - 1)
    rows = []
    for number in range(bins):
        active = index == number
        if active.any():
            rows.append({
                "bin": number,
                "count": int(active.sum()),
                "predicted": float(probability[active].mean()),
                "observed": float(outcome[active].mean()),
            })
    mace = float(np.average(
        [abs(row["predicted"] - row["observed"]) for row in rows],
        weights=[row["count"] for row in rows],
    ))
    return rows, mace


def _energy_score(samples, target):
    first = np.linalg.norm(samples - target[None], axis=1).mean()
    second = np.linalg.norm(samples - np.roll(samples, 1, axis=0), axis=1).mean()
    return float(first - 0.5 * second)


def _variogram_score(samples, target, rng, comparisons=4096, power=0.5):
    dimension = samples.shape[1]
    left = rng.integers(0, dimension, comparisons)
    right = rng.integers(0, dimension, comparisons)
    predicted = np.abs(samples[:, left] - samples[:, right]) ** power
    observed = np.abs(target[left] - target[right]) ** power
    return float(np.mean((observed - predicted.mean(axis=0)) ** 2))


def _independent(samples, rng):
    result = np.empty_like(samples)
    for component in range(samples.shape[1]):
        result[:, component] = samples[rng.permutation(len(samples)), component]
    return result


def _bootstrap_difference(full, independent, rng, draws=2000):
    difference = np.asarray(full) - np.asarray(independent)
    indices = rng.integers(0, len(difference), size=(draws, len(difference)))
    means = difference[indices].mean(axis=1)
    low, high = np.quantile(means, (0.025, 0.975))
    return {
        "mean_difference": float(difference.mean()),
        "ci95_low": float(low),
        "ci95_high": float(high),
        "full_better_fraction": float((difference < 0).mean()),
    }


def evaluate_protocol(
    sample_paths,
    *,
    num_samples=128,
    delta=0.15,
    gamma=0.20,
    max_pairs=2048,
    seed=0,
):
    """Evaluate E1--E4 with protein-level aggregation.

    The target and every Monte Carlo member use the same stabilized log-distance
    transform.  Independent ensembles are obtained by component-wise permutation,
    so their empirical marginals are exactly those of the joint ensemble.
    """
    rng = np.random.default_rng(seed)
    marginal_probability, marginal_outcome, pit = [], [], []
    joint_probability, joint_outcome = [], []
    coverage_levels = np.asarray((0.50, 0.80, 0.90, 0.95))
    joint_coverage, joint_radius = [], []
    per_protein = []
    for path in map(Path, sample_paths):
        samples, target, separation = _fields(
            path, num_samples, max_pairs, rng
        )
        event = np.abs(samples) <= delta
        observed_event = np.abs(target) <= delta
        marginal_probability.extend(event.mean(axis=0))
        marginal_outcome.extend(observed_event)
        pit.extend(((samples < target).sum(axis=0) + 0.5 * (samples == target).sum(axis=0)) / len(samples))

        available = np.arange(samples.shape[1])
        left = rng.choice(available, min(512, len(available)), replace=False)
        near_pool = np.flatnonzero(separation <= 12)
        far_pool = np.flatnonzero(separation > 12)
        near_pool = near_pool if len(near_pool) else available
        far_pool = far_pool if len(far_pool) else available
        right_near = rng.choice(near_pool, len(left), replace=True)
        right_far = rng.choice(far_pool, len(left), replace=True)
        for right in (right_near, right_far):
            joint_probability.extend((event[:, left] & event[:, right]).mean(axis=0))
            joint_outcome.extend(observed_event[left] & observed_event[right])

        independent = _independent(samples, rng)
        centre = np.median(samples, axis=0)
        scale = np.maximum(np.median(np.abs(samples - centre), axis=0), 1e-6)
        sample_radius = np.max(np.abs(samples - centre) / scale, axis=1)
        target_radius = np.max(np.abs(target - centre) / scale)
        radii = np.quantile(sample_radius, coverage_levels, method="higher")
        joint_coverage.append(target_radius <= radii)
        joint_radius.append(radii)
        full_energy = _energy_score(samples, target)
        independent_energy = _energy_score(independent, target)
        full_variogram = _variogram_score(samples, target, rng)
        independent_variogram = _variogram_score(independent, target, rng)
        region_size = min(128, samples.shape[1])
        region = rng.choice(samples.shape[1], region_size, replace=False)
        collective_probability = float(
            (np.mean(np.abs(samples[:, region]) > delta, axis=1) > gamma).mean()
        )
        collective_outcome = float(
            np.mean(np.abs(target[region]) > delta) > gamma
        )
        per_protein.append({
            "protein_id": path.stem.split("_", 1)[-1],
            "pairs": int(samples.shape[1]),
            "energy_full": full_energy,
            "energy_independent": independent_energy,
            "variogram_full": full_variogram,
            "variogram_independent": independent_variogram,
            "collective_probability": collective_probability,
            "collective_outcome": collective_outcome,
            "collective_brier": (collective_probability - collective_outcome) ** 2,
        })

    marginal_probability = np.asarray(marginal_probability)
    marginal_outcome = np.asarray(marginal_outcome)
    joint_probability = np.asarray(joint_probability)
    joint_outcome = np.asarray(joint_outcome)
    pit = np.asarray(pit)
    marginal_curve, marginal_mace = _binned_calibration(
        marginal_probability, marginal_outcome
    )
    joint_curve, joint_mace = _binned_calibration(
        joint_probability, joint_outcome
    )
    pit_counts, _ = np.histogram(pit, bins=np.linspace(0, 1, 11))
    joint_coverage = np.asarray(joint_coverage)
    joint_radius = np.asarray(joint_radius)
    energy_full = [row["energy_full"] for row in per_protein]
    energy_independent = [row["energy_independent"] for row in per_protein]
    variogram_full = [row["variogram_full"] for row in per_protein]
    variogram_independent = [row["variogram_independent"] for row in per_protein]
    return {
        "settings": {
            "proteins": len(per_protein), "samples": num_samples,
            "delta": delta, "gamma": gamma, "max_pairs": max_pairs,
        },
        "E1": {
            "mace": marginal_mace,
            "brier": float(np.mean((marginal_probability - marginal_outcome) ** 2)),
            "pit_ece": float(np.abs(pit_counts / pit_counts.sum() - 0.1).mean()),
            "reliability": marginal_curve,
        },
        "E2": {
            "joint_mace": joint_mace,
            "joint_brier": float(np.mean((joint_probability - joint_outcome) ** 2)),
            "collective_brier_macro": float(np.mean([row["collective_brier"] for row in per_protein])),
            "predictive_region_levels": coverage_levels.tolist(),
            "predictive_region_coverage": joint_coverage.mean(axis=0).tolist(),
            "predictive_region_radius": joint_radius.mean(axis=0).tolist(),
            "reliability": joint_curve,
        },
        "E3": {
            "energy_score_macro": float(np.mean(energy_full)),
            "variogram_score_macro": float(np.mean(variogram_full)),
        },
        "E4": {
            "energy": _bootstrap_difference(energy_full, energy_independent, rng),
            "variogram": _bootstrap_difference(variogram_full, variogram_independent, rng),
        },
        "per_protein": per_protein,
    }
