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
    samples = np.asarray(samples, dtype=np.float64)
    if len(samples) < 2:
        raise ValueError("Energy score requires at least two samples")
    scale = np.sqrt(samples.shape[1])
    first = np.linalg.norm(samples - target[None], axis=1).mean()
    squared_norm = np.sum(samples**2, axis=1)
    squared = squared_norm[:, None] + squared_norm[None] - 2 * samples @ samples.T
    distances = np.sqrt(np.maximum(squared, 0))
    np.fill_diagonal(distances, 0)
    second = distances.sum() / (len(samples) * (len(samples) - 1))
    return float((first - 0.5 * second) / scale)


def _variogram_score(samples, target, rng, comparisons=4096, power=0.5, indices=None):
    dimension = samples.shape[1]
    left, right = (
        (rng.integers(0, dimension, comparisons), rng.integers(0, dimension, comparisons))
        if indices is None else indices
    )
    predicted = np.abs(samples[:, left] - samples[:, right]) ** power
    observed = np.abs(target[left] - target[right]) ** power
    # Unbiased estimate of (observed - E forecast increment)^2.
    # This removes ensemble Monte Carlo variance, which differs by dependence.
    correction = predicted.var(axis=0, ddof=1) / len(samples)
    return float(np.mean((observed - predicted.mean(axis=0)) ** 2 - correction))


def _independent(samples, rng):
    result = np.empty_like(samples)
    for component in range(samples.shape[1]):
        result[:, component] = samples[rng.permutation(len(samples)), component]
    return result


def _randomized_rank_pit(samples, target, rng):
    """Finite-ensemble randomized ranks, including the observation in ties."""
    samples, target = np.asarray(samples), np.asarray(target)
    finite = np.isfinite(samples)
    less = (finite & (samples < target)).sum(axis=0)
    equal = (finite & (samples == target)).sum(axis=0)
    return (less + rng.uniform(size=target.shape) * (equal + 1)) / (finite.sum(axis=0) + 1)


def _bootstrap_difference(full, independent, rng, draws=2000):
    difference = np.asarray(full) - np.asarray(independent)
    indices = rng.integers(0, len(difference), size=(draws, len(difference)))
    means = difference[indices].mean(axis=1)
    low, high = np.quantile(means, (0.025, 0.975))
    return {
        "mean_full": float(np.mean(full)),
        "mean_independent": float(np.mean(independent)),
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
        pit.extend(_randomized_rank_pit(samples, target, rng))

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
        # Fit region geometry and calibrate its radius on disjoint members.
        # Reusing members for both tasks makes nominal coverage optimistic.
        fit, calibrate = np.array_split(samples, 2)
        centre = np.median(fit, axis=0)
        scale = np.maximum(np.median(np.abs(fit - centre), axis=0), 1e-6)
        sample_radius = np.max(np.abs(calibrate - centre) / scale, axis=1)
        target_radius = np.max(np.abs(target - centre) / scale)
        orders = np.ceil((len(calibrate)+1)*coverage_levels).astype(int)
        ordered_radius = np.concatenate([np.sort(sample_radius), [np.inf]])
        radii = ordered_radius[orders-1]
        joint_coverage.append(target_radius <= radii)
        joint_radius.append(radii)
        full_energy = _energy_score(samples, target)
        independent_energy = _energy_score(independent, target)
        comparison_indices = (rng.integers(0, samples.shape[1], 4096),
                              rng.integers(0, samples.shape[1], 4096))
        full_variogram = _variogram_score(samples, target, rng, indices=comparison_indices)
        independent_variogram = _variogram_score(independent, target, rng, indices=comparison_indices)
        deterministic = np.zeros_like(samples)
        af3_energy = _energy_score(deterministic, target)
        af3_variogram = _variogram_score(deterministic, target, rng, indices=comparison_indices)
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
            "energy_af3": af3_energy,
            "variogram_full": full_variogram,
            "variogram_independent": independent_variogram,
            "variogram_af3": af3_variogram,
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
    energy_af3 = [row["energy_af3"] for row in per_protein]
    variogram_full = [row["variogram_full"] for row in per_protein]
    variogram_independent = [row["variogram_independent"] for row in per_protein]
    variogram_af3 = [row["variogram_af3"] for row in per_protein]
    marginal_brier = float(np.mean((marginal_probability - marginal_outcome) ** 2))
    marginal_climatology = float(marginal_outcome.mean() * (1 - marginal_outcome.mean()))
    joint_brier = float(np.mean((joint_probability - joint_outcome) ** 2))
    joint_climatology = float(joint_outcome.mean() * (1 - joint_outcome.mean()))
    return {
        "settings": {
            "version": 2,
            "energy": "all-distinct-pairs U statistic, divided by sqrt(pair count)",
            "variogram": "shared feature comparisons, unbiased finite-ensemble correction",
            "regions": "disjoint fit/calibration members; ceil((n+1)*level) order statistics",
            "af3_baseline": "deterministic coordinates; not the AF3 confidence head",
            "proteins": len(per_protein), "samples": num_samples,
            "delta": delta, "gamma": gamma, "max_pairs": max_pairs,
        },
        "E1": {
            "mace": marginal_mace,
            "brier": marginal_brier,
            "brier_skill": float(1 - marginal_brier / max(marginal_climatology, 1e-12)),
            "pit_ece": float(np.abs(pit_counts / pit_counts.sum() - 0.1).mean()),
            "reliability": marginal_curve,
        },
        "E2": {
            "joint_mace": joint_mace,
            "joint_brier": joint_brier,
            "joint_brier_skill": float(1 - joint_brier / max(joint_climatology, 1e-12)),
            "collective_brier_macro": float(np.mean([row["collective_brier"] for row in per_protein])),
            "predictive_region_levels": coverage_levels.tolist(),
            "predictive_region_attainable_levels": (orders/(len(calibrate)+1)).tolist(),
            "predictive_region_coverage": joint_coverage.mean(axis=0).tolist(),
            "predictive_region_radius": joint_radius.mean(axis=0).tolist(),
            "reliability": joint_curve,
        },
        "E3": {
            "energy_score_macro": float(np.mean(energy_full)),
            "variogram_score_macro": float(np.mean(variogram_full)),
            "energy_skill_vs_af3": float(1 - np.mean(energy_full) / np.mean(energy_af3)),
            "energy_skill_vs_independent": float(1 - np.mean(energy_full) / np.mean(energy_independent)),
            "variogram_skill_vs_af3": float(1 - np.mean(variogram_full) / np.mean(variogram_af3)),
            "variogram_skill_vs_independent": float(1 - np.mean(variogram_full) / np.mean(variogram_independent)),
        },
        "E4": {
            "energy": _bootstrap_difference(energy_full, energy_independent, rng),
            "variogram": _bootstrap_difference(variogram_full, variogram_independent, rng),
        },
        "per_protein": per_protein,
    }


def _metric_table(axis, rows, title):
    axis.axis("off")
    table = axis.table(
        cellText=[[label, f"{value:.4f}"] for label, value in rows],
        colLabels=("Metrica", "Valore"),
        cellLoc="left",
        colLoc="left",
        loc="center",
    )
    table.auto_set_font_size(False)
    table.set_fontsize(10)
    table.scale(1.0, 1.45)
    axis.set_title(title, loc="left", fontweight="bold")


def plot_protocol_section(result, section, *, figsize=(12, 4), show=True):
    """Plot one E1--E4 protocol section without notebook-specific dependencies."""
    import matplotlib.pyplot as plt

    section = section.upper()
    data = result[section]
    figure, axes = plt.subplots(1, 2, figsize=figsize, constrained_layout=True)
    if section in {"E1", "E2"}:
        curve = data["reliability"]
        predicted = [row["predicted"] for row in curve]
        observed = [row["observed"] for row in curve]
        size = np.sqrt([row["count"] for row in curve]) * 5
        axes[0].plot((0, 1), (0, 1), "--", color="0.55", label="calibrazione ideale")
        axes[0].plot(predicted, observed, color="#2563eb", linewidth=1.5)
        axes[0].scatter(predicted, observed, s=size, color="#2563eb", alpha=0.8)
        axes[0].set(xlabel="Probabilità predetta", ylabel="Frequenza osservata", xlim=(0, 1), ylim=(0, 1))
        axes[0].set_title("Reliability diagram", loc="left", fontweight="bold")
        axes[0].legend(frameon=False)
        axes[0].grid(alpha=0.2)
    if section == "E1":
        _metric_table(axes[1], (
            ("MACE", data["mace"]),
            ("Brier score", data["brier"]),
            ("Brier skill vs prevalenza", data["brier_skill"]),
            ("PIT ECE", data["pit_ece"]),
        ), "Calibrazione marginale")
    elif section == "E2":
        levels = np.asarray(data["predictive_region_levels"])
        coverage = np.asarray(data["predictive_region_coverage"])
        axes[1].plot((0, 1), (0, 1), "--", color="0.55", label="coverage ideale")
        axes[1].plot(levels, coverage, "o-", color="#059669", label="coverage osservata")
        for x, y, radius in zip(levels, coverage, data["predictive_region_radius"]):
            axes[1].annotate(f"r={radius:.2f}", (x, y), xytext=(4, 5), textcoords="offset points", fontsize=8)
        axes[1].set(xlabel="Livello nominale", ylabel="Coverage macro", xlim=(0.45, 1), ylim=(0, 1))
        axes[1].set_title("Regioni predittive congiunte", loc="left", fontweight="bold")
        axes[1].legend(frameon=False)
        axes[1].grid(alpha=0.2)
        axes[1].text(
            0.98, 0.05,
            f"Joint MACE: {data['joint_mace']:.3f}\n"
            f"Joint Brier skill: {data['joint_brier_skill']:.3f}",
            transform=axes[1].transAxes, ha="right", va="bottom",
            bbox={"boxstyle": "round", "facecolor": "white", "alpha": 0.85},
        )
    elif section == "E3":
        _metric_table(axes[0], (
            ("Energy Score macro", data["energy_score_macro"]),
            ("Variogram Score macro", data["variogram_score_macro"]),
        ), "Qualità distribuzionale (↓ migliore)")
        _metric_table(axes[1], (
            ("Energy skill vs AF3", data["energy_skill_vs_af3"]),
            ("Energy skill vs indipendente", data["energy_skill_vs_independent"]),
            ("Variogram skill vs AF3", data["variogram_skill_vs_af3"]),
            ("Variogram skill vs indipendente", data["variogram_skill_vs_independent"]),
        ), "Skill score (1 − OTD/baseline; ↑ migliore)")
    elif section == "E4":
        names = ("Energy", "Variogram")
        metrics = (data["energy"], data["variogram"])
        x = np.arange(2)
        width = 0.34
        relative_full = [m["mean_full"] / m["mean_independent"] for m in metrics]
        axes[0].bar(x - width / 2, relative_full, width, label="OTD congiunto", color="#2563eb")
        axes[0].bar(x + width / 2, np.ones(2), width, label="Marginali indipendenti", color="#f59e0b")
        axes[0].set_xticks(x, names)
        axes[0].set_ylabel("Score relativo all'indipendente (↓ migliore)")
        axes[0].set_title("Ablazione delle dipendenze", loc="left", fontweight="bold")
        axes[0].legend(frameon=False)
        axes[0].grid(axis="y", alpha=0.2)
        difference = np.asarray([m["mean_difference"] for m in metrics])
        low = np.asarray([m["ci95_low"] for m in metrics])
        high = np.asarray([m["ci95_high"] for m in metrics])
        axes[1].axvline(0, linestyle="--", color="0.45")
        axes[1].errorbar(difference, x, xerr=(difference - low, high - difference), fmt="o", color="#7c3aed", capsize=4)
        axes[1].set_yticks(x, names)
        axes[1].set_xlabel("OTD − indipendente (negativo favorisce OTD)")
        axes[1].set_title("Differenza appaiata, IC 95%", loc="left", fontweight="bold")
        axes[1].grid(axis="x", alpha=0.2)
    else:
        plt.close(figure)
        raise ValueError("section must be E1, E2, E3 or E4")
    if show:
        plt.show()
    return figure


def plot_protocol_comparison(
    baseline, candidate, *, labels=("Baseline", "Multiscale"), figsize=(13, 4), show=True
):
    """Compare normalized protocol metrics and simultaneous coverage."""
    import matplotlib.pyplot as plt

    figure, axes = plt.subplots(1, 2, figsize=figsize, constrained_layout=True)
    metric_names = (
        "Brier marginale",
        "Brier congiunto",
        "Energy vs AF3",
        "Variogram vs AF3",
        "Energy dipendenze",
        "Variogram dipendenze",
    )
    def values(result):
        return np.asarray((
            result["E1"]["brier_skill"],
            result["E2"]["joint_brier_skill"],
            result["E3"]["energy_skill_vs_af3"],
            result["E3"]["variogram_skill_vs_af3"],
            result["E3"]["energy_skill_vs_independent"],
            result["E3"]["variogram_skill_vs_independent"],
        ))
    x = np.arange(len(metric_names))
    width = 0.38
    axes[0].axhline(0, color="0.4", linestyle="--", linewidth=1)
    axes[0].bar(x - width / 2, values(baseline), width, label=labels[0], color="#94a3b8")
    axes[0].bar(x + width / 2, values(candidate), width, label=labels[1], color="#2563eb")
    axes[0].set_xticks(x, metric_names, rotation=30, ha="right")
    axes[0].set_ylabel("Skill score (↑ migliore)")
    axes[0].set_title("Metriche normalizzate", loc="left", fontweight="bold")
    axes[0].legend(frameon=False)
    axes[0].grid(axis="y", alpha=0.2)

    axes[1].plot((0, 1), (0, 1), "--", color="0.5", label="ideale")
    for result, label, color in (
        (baseline, labels[0], "#94a3b8"),
        (candidate, labels[1], "#2563eb"),
    ):
        axes[1].plot(
            result["E2"]["predictive_region_levels"],
            result["E2"]["predictive_region_coverage"],
            "o-", label=label, color=color,
        )
    axes[1].set(xlabel="Livello nominale", ylabel="Coverage macro", xlim=(0.45, 1), ylim=(0, 1))
    axes[1].set_title("Coverage congiunta", loc="left", fontweight="bold")
    axes[1].legend(frameon=False)
    axes[1].grid(alpha=0.2)
    if show:
        plt.show()
    return figure
