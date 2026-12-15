"""Proper scoring rule for masked coordinate-residual fields."""

import jax
import jax.numpy as jnp
from af3_otd.geometry.confidence import (
    backbone_lddt_threshold_profile,
    backbone_pae_matrix,
    lddt_proxy_threshold_profile,
    pae_proxy_matrix,
)
from af3_otd.geometry.frames import af3_backbone_frames, backbone_frames, trace_frames


# The tensors used for training are padded to 384 residues. Window 1 is the
# residue-wise endpoint; the remaining windows linearly approach the full field.
MULTISCALE_WINDOWS = (1, *range(32, 384, 32))
# Dyadic contiguous residue blocks preserve the chain's natural ordering while
# spanning marginal, local, mesoscopic and near-global coordinate fields.
COORDINATE_WINDOWS = (1, 2, 4, 8, 16, 32, 64, 128, 256)
RANDOM_SUBSET_SIZES = (1, 2, 4, 16, 64)
RANDOM_SUBSET_COUNTS = (510, 2048, 1024, 512, 128)
VARIOGRAM_LAGS = (1, 2, 4, 8, 16, 32, 64, 128, 256)
LOG_DISTANCE_WINDOWS = (32, 128, 384)
EDGE_SEQUENCE_LAGS = (1, 4, 16)
EDGE_CONTACT_CUTOFF = 15.0
EDGE_CONTACT_NEIGHBOURS = 8
# Cumulative k-NN boundaries.  The score uses the disjoint rank shells
# 1--4, 5--8, 9--16 and 17--32, rather than repeatedly scoring nested graphs.
BACKBONE_CONTACT_NEIGHBOURS = (4, 8, 16, 32)


def _crps_terms(samples, target, support):
    """Accuracy and unbiased diversity of a masked empirical distribution."""
    k = samples.shape[1]
    if k < 2:
        raise ValueError("Unbiased profile ES requires at least two samples")
    axes = tuple(range(2, samples.ndim))
    count = jnp.maximum(support.sum(axis=tuple(range(1, support.ndim))), 1)
    accuracy = (
        jnp.where(support[:, None], jnp.abs(samples - target[:, None]), 0.0).sum(
            axis=axes
        )
        / count[:, None]
    ).mean(axis=1)
    ordered = jnp.sort(samples, axis=1)
    rank = jnp.arange(1, k).astype(samples.dtype)
    coefficients = (rank * (k - rank)).reshape((1, k - 1) + (1,) * (samples.ndim - 2))
    pair_difference = (
        2
        * jnp.sum((ordered[:, 1:] - ordered[:, :-1]) * coefficients, axis=1)
        / (k * (k - 1))
    )
    diversity = (
        jnp.where(support, pair_difference, 0.0).sum(axis=tuple(range(1, support.ndim)))
        / count
    )
    return accuracy, diversity


def _elementwise_crps_terms(samples, target):
    """Per-observable accuracy and unbiased empirical diversity."""
    k = samples.shape[1]
    if k < 2:
        raise ValueError("Unbiased CRPS requires at least two samples")
    accuracy = jnp.mean(jnp.abs(samples - target[:, None]), axis=1)
    ordered = jnp.sort(samples, axis=1)
    rank = jnp.arange(1, k).astype(samples.dtype)
    coefficients = rank * (k - rank)
    coefficients = coefficients.reshape((1, k - 1) + (1,) * (samples.ndim - 2))
    diversity = 2 * jnp.sum(
        (ordered[:, 1:] - ordered[:, :-1]) * coefficients, axis=1
    ) / (k * (k - 1))
    return accuracy, diversity


def _masked_average(values, support, axes):
    support = jnp.asarray(support, dtype=bool)
    count = jnp.maximum(support.sum(axis=axes), 1)
    return jnp.where(support, values, 0).sum(axis=axes) / count


def _global_mean_crps(samples, target, support):
    """CRPS of one masked mean observable per protein."""
    support = jnp.asarray(support, dtype=bool)
    axes = tuple(range(1, support.ndim))
    count = jnp.maximum(support.sum(axis=axes), 1)
    sample_means = jnp.where(support[:, None], samples, 0.0).sum(
        axis=tuple(range(2, samples.ndim))
    ) / count[:, None]
    target_means = jnp.where(support, target, 0.0).sum(axis=axes) / count
    accuracy, diversity = _elementwise_crps_terms(sample_means, target_means)
    score = (accuracy - 0.5 * diversity).mean()
    return score, accuracy.mean(), diversity.mean()


def _masked_spearman(left, right, support):
    """Mean per-example Spearman correlation for checkpoint diagnostics."""
    left = left.reshape(left.shape[0], -1)
    right = right.reshape(right.shape[0], -1)
    support = jnp.asarray(support, dtype=bool).reshape(support.shape[0], -1)

    def correlation(x, y, valid):
        size = x.shape[0]
        sentinel = jnp.asarray(jnp.inf, dtype=x.dtype)
        x_rank = jnp.argsort(jnp.argsort(jnp.where(valid, x, sentinel))).astype(x.dtype)
        y_rank = jnp.argsort(jnp.argsort(jnp.where(valid, y, sentinel))).astype(y.dtype)
        count = jnp.maximum(valid.sum(), 1)
        x_mean = jnp.where(valid, x_rank, 0).sum() / count
        y_mean = jnp.where(valid, y_rank, 0).sum() / count
        x_centered = jnp.where(valid, x_rank - x_mean, 0)
        y_centered = jnp.where(valid, y_rank - y_mean, 0)
        denominator = jnp.sqrt(
            jnp.sum(x_centered**2) * jnp.sum(y_centered**2) + 1e-12
        )
        return jnp.sum(x_centered * y_centered) / denominator

    return jax.vmap(correlation)(left, right, support).mean()


def _masked_joint_energy_terms(samples, target, support):
    """Per-example Energy Score terms for one masked multivariate field."""
    sample_count = samples.shape[1]
    if sample_count < 2:
        raise ValueError("unbiased joint Energy Score requires at least two samples")
    support = jnp.asarray(support, dtype=bool)
    sample_values = jnp.where(support[:, None], samples, 0.0)
    target_values = jnp.where(support, target, 0.0)
    normalizer = jnp.sqrt(jnp.maximum(support.sum(axis=tuple(range(1, support.ndim))), 1))

    accuracy_squared = jnp.sum(
        (sample_values - target_values[:, None]) ** 2,
        axis=tuple(range(2, samples.ndim)),
    )
    accuracy = (
        jnp.sqrt(jnp.maximum(accuracy_squared, 0.0) + 1e-12) - 1e-6
    ) / normalizer[:, None]

    flattened = sample_values.reshape(sample_values.shape[:2] + (-1,))
    squared_norm = jnp.sum(flattened**2, axis=-1)
    gram = jnp.einsum("bkd,bjd->bkj", flattened, flattened)
    pairwise_squared = jnp.maximum(
        squared_norm[:, :, None] + squared_norm[:, None, :] - 2.0 * gram, 0.0
    )
    pairwise = (
        jnp.sqrt(pairwise_squared + 1e-12) - 1e-6
    ) / normalizer[:, None, None]
    off_diagonal = 1.0 - jnp.eye(sample_count, dtype=samples.dtype)
    diversity = (pairwise * off_diagonal[None]).sum(axis=(1, 2))
    diversity /= sample_count * (sample_count - 1)
    return accuracy.mean(axis=1), diversity


def _windowed_profile_energy_terms(samples, target, support, window_size):
    """Per-protein Energy Score averaged over contiguous profile windows."""
    length = samples.shape[2]
    pad = (-length) % window_size
    samples = jnp.pad(samples, ((0, 0), (0, 0), (0, pad), (0, 0)))
    target = jnp.pad(target, ((0, 0), (0, pad), (0, 0)))
    support = jnp.pad(support, ((0, 0), (0, pad), (0, 0)))
    batch, sample_count = samples.shape[:2]
    groups = samples.shape[2] // window_size
    grouped_samples = samples.reshape(
        batch, sample_count, groups, window_size, samples.shape[-1]
    ).transpose(0, 2, 1, 3, 4).reshape(
        batch * groups, sample_count, window_size, samples.shape[-1]
    )
    grouped_target = target.reshape(
        batch * groups, window_size, target.shape[-1]
    )
    grouped_support = support.reshape(
        batch * groups, window_size, support.shape[-1]
    )
    accuracy, diversity = _masked_joint_energy_terms(
        grouped_samples, grouped_target, grouped_support
    )
    active = grouped_support.any(axis=(1, 2)).reshape(batch, groups)
    accuracy = accuracy.reshape(batch, groups)
    diversity = diversity.reshape(batch, groups)
    return (
        _masked_average(accuracy, active, axes=(1,)),
        _masked_average(diversity, active, axes=(1,)),
    )


def _windowed_matrix_energy_terms(samples, target, support, window_size):
    """Per-protein Energy Score averaged over all directed matrix tiles."""
    length = samples.shape[2]
    pad = (-length) % window_size
    samples = jnp.pad(samples, ((0, 0), (0, 0), (0, pad), (0, pad)))
    target = jnp.pad(target, ((0, 0), (0, pad), (0, pad)))
    support = jnp.pad(support, ((0, 0), (0, pad), (0, pad)))
    batch, sample_count = samples.shape[:2]
    groups = samples.shape[2] // window_size
    grouped_samples = samples.reshape(
        batch, sample_count, groups, window_size, groups, window_size
    ).transpose(0, 2, 4, 1, 3, 5).reshape(
        batch * groups * groups, sample_count, window_size, window_size
    )
    grouped_target = target.reshape(
        batch, groups, window_size, groups, window_size
    ).transpose(0, 1, 3, 2, 4).reshape(
        batch * groups * groups, window_size, window_size
    )
    grouped_support = support.reshape(
        batch, groups, window_size, groups, window_size
    ).transpose(0, 1, 3, 2, 4).reshape(
        batch * groups * groups, window_size, window_size
    )
    accuracy, diversity = _masked_joint_energy_terms(
        grouped_samples, grouped_target, grouped_support
    )
    active = grouped_support.any(axis=(1, 2)).reshape(batch, groups, groups)
    accuracy = accuracy.reshape(batch, groups, groups)
    diversity = diversity.reshape(batch, groups, groups)
    return (
        _masked_average(accuracy, active, axes=(1, 2)),
        _masked_average(diversity, active, axes=(1, 2)),
    )


def joint_residual_energy_score(samples, target, reference, mask):
    """Energy Score on each protein's complete local-frame residual field.

    Distances are masked Frobenius norms divided by ``sqrt(N_valid)``.  The
    diversity term is the off-diagonal U-statistic, so no self-pairs bias the
    finite-ensemble estimate.  Pairwise distances are formed from Gram
    matrices to avoid materialising a [B,K,K,L,3] difference tensor.
    """
    if samples.ndim != 4 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError(
            f"invalid sample/target shapes: {samples.shape}, {target.shape}"
        )
    if reference.shape != target.shape or mask.shape != target.shape[:2]:
        raise ValueError("reference and mask must match the target")
    sample_count = samples.shape[1]
    if sample_count < 2:
        raise ValueError("unbiased joint Energy Score requires at least two samples")

    frames, frame_valid = trace_frames(reference, mask, 1e-8, jnp)
    valid = mask & frame_valid
    sample_local = jnp.einsum("blci,bklc->bkli", frames, samples)
    target_local = jnp.einsum("blci,blc->bli", frames, target)
    sample_local = jnp.where(valid[:, None, :, None], sample_local, 0.0)
    target_local = jnp.where(valid[:, :, None], target_local, 0.0)
    normalizer = jnp.sqrt(jnp.maximum(valid.sum(axis=-1), 1))

    accuracy_squared = jnp.sum(
        (sample_local - target_local[:, None]) ** 2, axis=(-2, -1)
    )
    accuracy = (
        jnp.sqrt(jnp.maximum(accuracy_squared, 0.0) + 1e-12) - 1e-6
    ) / normalizer[:, None]

    flattened = sample_local.reshape(sample_local.shape[:2] + (-1,))
    squared_norm = jnp.sum(flattened**2, axis=-1)
    gram = jnp.einsum("bkd,bjd->bkj", flattened, flattened)
    pairwise_squared = jnp.maximum(
        squared_norm[:, :, None] + squared_norm[:, None, :] - 2.0 * gram, 0.0
    )
    pairwise = (jnp.sqrt(pairwise_squared + 1e-12) - 1e-6) / normalizer[:, None, None]
    off_diagonal = 1.0 - jnp.eye(sample_count, dtype=samples.dtype)
    diversity = (pairwise * off_diagonal[None]).sum(axis=(1, 2))
    diversity /= sample_count * (sample_count - 1)
    score = (accuracy.mean(axis=1) - 0.5 * diversity).mean()
    return score, {
        "joint_residual_es": score,
        "joint_residual_es_accuracy": accuracy.mean(),
        "joint_residual_es_diversity": diversity.mean(),
    }


def multiscale_log_distance_energy_score(
    samples,
    target,
    reference,
    mask,
    window_sizes=LOG_DISTANCE_WINDOWS,
    eps=1e-6,
):
    """Energy Score on stabilized log-distance residuals at several scales.

    A scale is a residue-window width.  Every pair of windows is scored, so the
    objective includes local, long-range and cross-region tiles.  The shared
    helper normalizes every tile by the square root of its valid component
    count before tiles and scales are macro-averaged.
    """
    if samples.ndim != 4 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,3] and target [B,L,3]")
    if reference.shape != target.shape or mask.shape != target.shape[:2]:
        raise ValueError("Reference and mask must match the target")
    if not window_sizes or any(size <= 0 for size in window_sizes):
        raise ValueError("window_sizes must contain positive integers")

    sample_coordinates = reference[:, None] + samples
    target_coordinates = reference + target
    sample_delta = sample_coordinates[..., :, None, :] - sample_coordinates[..., None, :, :]
    target_delta = target_coordinates[..., :, None, :] - target_coordinates[..., None, :, :]
    reference_delta = reference[..., :, None, :] - reference[..., None, :, :]
    sample_log_distance = 0.5 * jnp.log(jnp.sum(sample_delta**2, axis=-1) + eps**2)
    target_log_distance = 0.5 * jnp.log(jnp.sum(target_delta**2, axis=-1) + eps**2)
    reference_log_distance = 0.5 * jnp.log(jnp.sum(reference_delta**2, axis=-1) + eps**2)
    sample_field = sample_log_distance - reference_log_distance[:, None]
    target_field = target_log_distance - reference_log_distance

    length = samples.shape[2]
    index = jnp.arange(length)
    support = (
        jnp.asarray(mask, dtype=bool)[:, :, None]
        & jnp.asarray(mask, dtype=bool)[:, None, :]
        & (jnp.abs(index[:, None] - index[None, :]) >= 2)[None]
    )
    scores = []
    metrics = {}
    for size in window_sizes:
        accuracy, diversity = _windowed_matrix_energy_terms(
            sample_field, target_field, support, size
        )
        score = (accuracy - 0.5 * diversity).mean()
        prefix = f"log_distance_es_w{size}"
        metrics[prefix] = score
        metrics[f"{prefix}_accuracy"] = accuracy.mean()
        metrics[f"{prefix}_diversity"] = diversity.mean()
        scores.append(score)
    multiscale = jnp.mean(jnp.stack(scores))
    metrics["multiscale_log_distance_es"] = multiscale
    return multiscale, metrics


def _edge_energy_terms(sample_local, target_local, valid, left, right, edge_valid):
    """Per-protein mean of fixed-dimensional two-residue Energy Scores."""
    batch, sample_count = sample_local.shape[:2]
    gather_samples = jax.vmap(lambda values, indices: values[:, indices, :])
    gather_values = jax.vmap(lambda values, indices: values[indices, :])
    gather_mask = jax.vmap(lambda values, indices: values[indices])
    sample_left = gather_samples(sample_local, left)
    sample_right = gather_samples(sample_local, right)
    edge_samples = jnp.stack((sample_left, sample_right), axis=-2)
    target_left = gather_values(target_local, left)
    target_right = gather_values(target_local, right)
    edge_target = jnp.stack((target_left, target_right), axis=-2)
    support = edge_valid & gather_mask(valid, left) & gather_mask(valid, right)

    edge_count = left.shape[1]
    accuracy, diversity = _masked_joint_energy_terms(
        edge_samples.transpose(0, 2, 1, 3, 4).reshape(
            batch * edge_count, sample_count, 2, 3
        ),
        edge_target.reshape(batch * edge_count, 2, 3),
        jnp.broadcast_to(
            support[..., None, None], (batch, edge_count, 2, 3)
        ).reshape(batch * edge_count, 2, 3),
    )
    accuracy = accuracy.reshape(batch, edge_count)
    diversity = diversity.reshape(batch, edge_count)
    return (
        _masked_average(accuracy, support, axes=(1,)),
        _masked_average(diversity, support, axes=(1,)),
        support.any(axis=1),
    )


def edge_residual_energy_score(
    samples,
    target,
    reference,
    mask,
    sequence_lags=EDGE_SEQUENCE_LAGS,
    contact_cutoff=EDGE_CONTACT_CUTOFF,
    contact_neighbours=EDGE_CONTACT_NEIGHBOURS,
):
    """Energy Score on selected pairs of local C-alpha residuals.

    Sequence-lag and spatial-contact families receive equal weight, regardless
    of their edge counts. Spatial neighbours are selected from the AF3
    reference only, so the scoring rule never uses the experimental target to
    choose which observables to score.
    """
    if samples.ndim != 4 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,3] and target [B,L,3]")
    if reference.shape != target.shape or mask.shape != target.shape[:2]:
        raise ValueError("Reference and mask must match the target")
    length = samples.shape[2]
    if not sequence_lags or any(lag <= 0 or lag >= length for lag in sequence_lags):
        raise ValueError("sequence lags must lie strictly between zero and length")
    if contact_neighbours < 1 or contact_neighbours >= length:
        raise ValueError("contact_neighbours must lie in [1, length)")

    frames, frame_valid = trace_frames(reference, mask, 1e-8, jnp)
    valid = jnp.asarray(mask, dtype=bool) & frame_valid
    sample_local = jnp.einsum("blci,bklc->bkli", frames, samples)
    target_local = jnp.einsum("blci,blc->bli", frames, target)

    family_terms = []
    metrics = {}
    for lag in sequence_lags:
        left = jnp.broadcast_to(jnp.arange(length - lag), (samples.shape[0], length - lag))
        right = left + lag
        edge_valid = jnp.ones_like(left, dtype=bool)
        accuracy, diversity, active = _edge_energy_terms(
            sample_local, target_local, valid, left, right, edge_valid
        )
        family_terms.append((accuracy, diversity, active))
        prefix = f"edge_residual_es_seq{lag}"
        metrics[prefix] = (accuracy - 0.5 * diversity).mean()
        metrics[f"{prefix}_accuracy"] = accuracy.mean()
        metrics[f"{prefix}_diversity"] = diversity.mean()

    positions = reference
    squared_distance = jnp.sum(
        (positions[:, :, None, :] - positions[:, None, :, :]) ** 2, axis=-1
    )
    index = jnp.arange(length)
    separated = jnp.abs(index[:, None] - index[None, :]) > 4
    candidate = (
        valid[:, :, None]
        & valid[:, None, :]
        & separated[None]
        & (squared_distance < contact_cutoff**2)
    )
    ranked_distance = jnp.where(candidate, squared_distance, jnp.inf)
    neighbours = jnp.argsort(ranked_distance, axis=-1)[..., :contact_neighbours]
    left = jnp.broadcast_to(index[None, :, None], neighbours.shape).reshape(
        samples.shape[0], -1
    )
    right = neighbours.reshape(samples.shape[0], -1)
    edge_valid = jnp.take_along_axis(candidate, neighbours, axis=-1).reshape(
        samples.shape[0], -1
    )
    accuracy, diversity, active = _edge_energy_terms(
        sample_local, target_local, valid, left, right, edge_valid
    )
    family_terms.append((accuracy, diversity, active))
    metrics["edge_residual_es_contact"] = (accuracy - 0.5 * diversity).mean()
    metrics["edge_residual_es_contact_accuracy"] = accuracy.mean()
    metrics["edge_residual_es_contact_diversity"] = diversity.mean()

    family_accuracy = jnp.stack([term[0] for term in family_terms], axis=1)
    family_diversity = jnp.stack([term[1] for term in family_terms], axis=1)
    family_active = jnp.stack([term[2] for term in family_terms], axis=1)
    protein_accuracy = _masked_average(family_accuracy, family_active, axes=(1,))
    protein_diversity = _masked_average(family_diversity, family_active, axes=(1,))
    score = (protein_accuracy - 0.5 * protein_diversity).mean()
    metrics.update(
        edge_residual_es=score,
        edge_residual_es_accuracy=protein_accuracy.mean(),
        edge_residual_es_diversity=protein_diversity.mean(),
    )
    return score, metrics


def joint_backbone_energy_score(samples, target, atom_mask):
    """Energy Score on the complete masked N-CA-C-O residual field."""
    valid = jnp.asarray(atom_mask, dtype=bool)
    sample_values = jnp.where(valid[:, None, :, :, None], samples, 0.0)
    target_values = jnp.where(valid[:, :, :, None], target, 0.0)
    normalizer = jnp.sqrt(jnp.maximum(valid.sum(axis=(1, 2)), 1))
    accuracy = jnp.sqrt(jnp.sum((sample_values - target_values[:, None]) ** 2, axis=(-3, -2, -1)) + 1e-12)
    accuracy /= normalizer[:, None]
    flat = sample_values.reshape(sample_values.shape[:2] + (-1,))
    norms = jnp.sum(flat**2, axis=-1)
    distances = jnp.sqrt(jnp.maximum(norms[:, :, None] + norms[:, None, :] - 2 * jnp.einsum("bkd,bjd->bkj", flat, flat), 0) + 1e-12)
    distances /= normalizer[:, None, None]
    k = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(k, dtype=samples.dtype)
    diversity = (distances * off_diagonal[None]).sum(axis=(1, 2)) / (k * (k - 1))
    score = (accuracy.mean(axis=1) - 0.5 * diversity).mean()
    return score, {"joint_residual_es": score, "joint_residual_es_accuracy": accuracy.mean(), "joint_residual_es_diversity": diversity.mean()}


def _align_backbone_to_reference(coordinates, reference, atom_mask):
    """Remove the global SE(3) gauge with a masked Kabsch alignment.

    ``coordinates`` is [B,K,L,A,3].  Each member is aligned independently to
    the AF3 reference.  The optimal rotation is stop-gradient: by the envelope
    theorem the score gradient only needs the aligned residual, and this avoids
    unstable SVD derivatives for nearly planar local structures.
    """
    batch, samples = coordinates.shape[:2]
    values = coordinates.reshape(batch, samples, -1, 3)
    anchors = reference.reshape(batch, -1, 3)
    valid = jnp.asarray(atom_mask, dtype=coordinates.dtype).reshape(batch, -1)
    count = jnp.maximum(valid.sum(axis=1), 1.0)
    value_centre = (
        (values * valid[:, None, :, None]).sum(axis=2)
        / count[:, None, None]
    )
    anchor_centre = (
        (anchors * valid[..., None]).sum(axis=1) / count[:, None]
    )
    centred = values - value_centre[:, :, None, :]
    centred_anchor = anchors - anchor_centre[:, None, :]
    covariance = jnp.einsum(
        "bkni,bnj,bn->bkij", centred, centred_anchor, valid
    )
    left, _, right_t = jnp.linalg.svd(covariance, full_matrices=False)
    raw_rotation = left @ right_t
    determinant = jnp.linalg.det(raw_rotation)
    correction = jnp.broadcast_to(
        jnp.eye(3, dtype=coordinates.dtype), raw_rotation.shape
    ).at[..., 2, 2].set(jnp.where(determinant < 0, -1.0, 1.0))
    rotation = jax.lax.stop_gradient(left @ correction @ right_t)
    aligned = jnp.einsum("bkni,bkij->bknj", centred, rotation)
    aligned = aligned + anchor_centre[:, None, None, :]
    return aligned.reshape(coordinates.shape)


def gauge_fixed_backbone_residuals(samples, target, reference, atom_mask):
    """Represent samples and target in the AF3-anchored SE(3) quotient."""
    sample_coordinates = reference[:, None] + samples
    target_coordinates = reference[:, None] + target[:, None]
    aligned_samples = _align_backbone_to_reference(
        sample_coordinates, reference, atom_mask
    )
    aligned_target = _align_backbone_to_reference(
        target_coordinates, reference, atom_mask
    )[:, 0]
    return aligned_samples - reference[:, None], aligned_target - reference


def multiscale_backbone_variogram_score(
    samples,
    target,
    atom_mask,
    *,
    reference=None,
    lags=VARIOGRAM_LAGS,
    power=0.5,
):
    """Variogram score for joint backbone-coordinate increments.

    Sequence lags span peptide-local through domain-scale motion.  The score
    compares the ensemble expectation of each rigid-gauge-free increment with
    the observed increment, so independently permuting residues changes the
    objective while leaving all coordinate marginals untouched.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if not lags or any(lag <= 0 or lag >= samples.shape[2] for lag in lags):
        raise ValueError("variogram lags must lie within the padded sequence")
    if not 0.0 < power <= 2.0:
        raise ValueError("variogram power must be in (0, 2]")
    if reference is not None:
        samples, target = gauge_fixed_backbone_residuals(
            samples, target, reference, atom_mask
        )

    metrics = {}
    scale_scores = []
    valid = jnp.asarray(atom_mask, dtype=bool)
    for lag in lags:
        support = valid[:, lag:] & valid[:, :-lag]
        sample_delta = samples[:, :, lag:] - samples[:, :, :-lag]
        target_delta = target[:, lag:] - target[:, :-lag]
        sample_increment = (
            jnp.sum(sample_delta**2, axis=-1) + 1e-8
        ) ** (power / 2.0)
        target_increment = (
            jnp.sum(target_delta**2, axis=-1) + 1e-8
        ) ** (power / 2.0)
        expected = sample_increment.mean(axis=1)
        squared = (expected - target_increment) ** 2
        count = jnp.maximum(support.sum(axis=(1, 2)), 1)
        per_protein = (
            jnp.where(support, squared, 0).sum(axis=(1, 2)) / count
        )
        score = per_protein.mean()
        metrics[f"coordinate_variogram_lag{lag}"] = score
        scale_scores.append(score)
    total = jnp.mean(jnp.stack(scale_scores))
    metrics["multiscale_coordinate_variogram"] = total
    return total, metrics


def multiscale_backbone_energy_score(
    samples,
    target,
    atom_mask,
    window_sizes=COORDINATE_WINDOWS,
    marginal_weight=0.8,
    intermediate_weight=0.1,
    global_weight=0.1,
    reference=None,
    spatial_weight=0.0, spatial_ca=None, spatial_mask=None, relative_weight=0.0,
):
    """Composite Energy Score on one canonical backbone coordinate field.

    Residue windows supervise the same N-CA-C-O residual coordinates from the
    single-residue marginal through local joint distributions.  The final
    term scores the complete protein.  Positive weighted sums of these proper
    scores remain proper, while giving finite-sample gradients to fine scales.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if not window_sizes or window_sizes[0] != 1:
        raise ValueError("window_sizes must start with the marginal scale 1")
    if any(size <= 0 for size in window_sizes):
        raise ValueError("window sizes must be positive")
    weights = (marginal_weight, intermediate_weight, global_weight, spatial_weight, relative_weight)
    if any(weight < 0 for weight in weights) or abs(sum(weights) - 1.0) > 1e-8:
        raise ValueError("scale-family weights must be non-negative and sum to one")
    if reference is not None:
        if reference.shape != target.shape:
            raise ValueError("reference must match the target backbone")
        samples, target = gauge_fixed_backbone_residuals(
            samples, target, reference, atom_mask
        )

    batch, sample_count, length, atoms, xyz = samples.shape
    flattened_samples = samples.reshape(batch, sample_count, length, atoms * xyz)
    flattened_target = target.reshape(batch, length, atoms * xyz)
    coordinate_support = jnp.broadcast_to(
        jnp.asarray(atom_mask, dtype=bool)[..., None], target.shape
    )
    support = coordinate_support.reshape(batch, length, atoms * xyz)

    spatial_score = 0.0
    metrics = {}
    relative_score = 0.0
    if spatial_weight or relative_weight:
        # Fixed AF3 C-alpha neighbourhoods, including the centre, within 15 A.
        b, k, length, dim = flattened_samples.shape
        delta = spatial_ca[:, :, None] - spatial_ca[:, None, :]
        dist2 = (delta ** 2).sum(-1)
        valid = spatial_mask[:, :, None] & spatial_mask[:, None, :] & (dist2 <= 225)
        neg_dist, idx = jax.lax.top_k(jnp.where(valid, -dist2, -jnp.inf), min(16, length))
        batch_idx = jnp.arange(b)[:, None, None]
        grouped = flattened_samples.transpose(0, 2, 1, 3)[batch_idx, idx]
        grouped = grouped.transpose(0, 1, 3, 2, 4).reshape(b * length, k, -1)
        truth = flattened_target[batch_idx, idx].reshape(b * length, -1)
        group_support = support[batch_idx, idx] & jnp.isfinite(neg_dist)[..., None]
        acc, div = _masked_joint_energy_terms(grouped, truth, group_support.reshape(b * length, -1))
        active = group_support.any(axis=(2, 3)) & support.any(axis=-1)
        spatial_score = _masked_average((acc - 0.5 * div).reshape(b, length), active, axes=(1,)).mean()
        metrics["coordinate_es_spatial"] = spatial_score
        if relative_weight:
            # One joint vector of C-alpha displacement differences per centre.
            # Exclude self, padded neighbours and unobserved endpoints.
            ca = samples[..., 1, :].transpose(0, 2, 1, 3)
            ref = target[..., 1, :]
            diffs = ca[:, :, None] - ca[batch_idx, idx]
            diffs = diffs.transpose(0, 1, 3, 2, 4).reshape(b * length, k, -1)
            observed = ref[:, :, None] - ref[batch_idx, idx]
            ok = jnp.isfinite(neg_dist) & (idx != jnp.arange(length)[None, :, None])
            ca_valid = atom_mask[..., 1].astype(bool)
            ok &= ca_valid[:, :, None] & ca_valid[batch_idx, idx]
            dims = jnp.broadcast_to(ok[..., None], observed.shape)
            acc, div = _masked_joint_energy_terms(
                diffs, observed.reshape(b * length, -1), dims.reshape(b * length, -1))
            relative_score = _masked_average(
                (acc - 0.5 * div).reshape(b, length), ok.any(-1), axes=(1,)).mean()
            metrics["coordinate_es_relative"] = relative_score
    window_scores = []
    for size in window_sizes:
        accuracy, diversity = _windowed_profile_energy_terms(
            flattened_samples, flattened_target, support, size
        )
        score = (accuracy - 0.5 * diversity).mean()
        prefix = f"coordinate_es_w{size}"
        metrics[prefix] = score
        metrics[f"{prefix}_accuracy"] = accuracy.mean()
        metrics[f"{prefix}_diversity"] = diversity.mean()
        window_scores.append(score)

    global_accuracy, global_diversity = _masked_joint_energy_terms(
        samples, target, coordinate_support
    )
    global_score = (global_accuracy - 0.5 * global_diversity).mean()
    intermediate = (
        jnp.mean(jnp.stack(window_scores[1:]))
        if len(window_scores) > 1 else global_score
    )
    score = (
        marginal_weight * window_scores[0]
        + intermediate_weight * intermediate
        + global_weight * global_score
        + spatial_weight * spatial_score
        + relative_weight * relative_score
    )
    metrics.update(
        coordinate_es_global=global_score,
        coordinate_es_global_accuracy=global_accuracy.mean(),
        coordinate_es_global_diversity=global_diversity.mean(),
        multiscale_coordinate_es=score,
    )
    return score, metrics


def _random_subset_profile_energy_terms(
    samples, target, support, key, subset_size, subset_count,
):
    """Per-protein ES averaged over random non-contiguous residue subsets."""
    batch, sample_count, length, width = samples.shape
    residue_valid = support.any(axis=-1)
    keys = jax.random.split(key, batch)

    def choose(example_key, valid):
        # Independent Gumbel top-k draws give uniform subsets without
        # replacement inside each tuple. Repetition across tuples is the
        # intended Monte Carlo estimator of the complete subset average.
        noise = jax.random.gumbel(example_key, (subset_count, length))
        logits = jnp.where(valid[None], noise, -jnp.inf)
        return jax.lax.top_k(logits, subset_size)[1]

    indices = jax.vmap(choose)(keys, residue_valid)

    def gather_sample(example, example_indices):
        return jax.vmap(lambda member: member[example_indices])(example)

    subset_samples = jax.vmap(gather_sample)(samples, indices)
    subset_target = jax.vmap(lambda value, index: value[index])(target, indices)
    subset_support = jax.vmap(lambda value, index: value[index])(support, indices)
    subset_samples = subset_samples.transpose(0, 2, 1, 3, 4).reshape(
        batch * subset_count, sample_count, subset_size, width
    )
    subset_target = subset_target.reshape(
        batch * subset_count, subset_size, width
    )
    subset_support = subset_support.reshape(
        batch * subset_count, subset_size, width
    )
    accuracy, diversity = _masked_joint_energy_terms(
        subset_samples, subset_target, subset_support
    )
    active = subset_support.any(axis=(1, 2)).reshape(batch, subset_count)
    accuracy = accuracy.reshape(batch, subset_count)
    diversity = diversity.reshape(batch, subset_count)
    return (
        _masked_average(accuracy, active, axes=(1,)),
        _masked_average(diversity, active, axes=(1,)),
    )


def random_subset_backbone_energy_score(
    samples,
    target,
    atom_mask,
    key,
    subset_sizes=RANDOM_SUBSET_SIZES,
    subset_counts=RANDOM_SUBSET_COUNTS,
    marginal_weight=0.5,
    intermediate_weight=0.25,
    global_weight=0.25,
    reference=None,
):
    """Energy Score on random residue tuples and the complete backbone field.

    Unlike contiguous sequence windows, every tuple may join residues from
    distant regions. Scale two therefore estimates the average Energy Score
    over all bivariate backbone marginals, exposing residue-pair dependence
    while retaining the N-CA-C-O orientation needed to derive directional PAE.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if not subset_sizes or subset_sizes[0] != 1:
        raise ValueError("subset_sizes must start with the marginal scale 1")
    if len(subset_sizes) != len(subset_counts):
        raise ValueError("subset_sizes and subset_counts must have equal length")
    if any(size <= 0 or size > samples.shape[2] for size in subset_sizes):
        raise ValueError("subset sizes must lie within the padded sequence")
    if any(count <= 0 for count in subset_counts):
        raise ValueError("subset counts must be positive")
    weights = (marginal_weight, intermediate_weight, global_weight)
    if any(weight < 0 for weight in weights) or abs(sum(weights) - 1.0) > 1e-8:
        raise ValueError("scale-family weights must be non-negative and sum to one")
    if reference is not None:
        if reference.shape != target.shape:
            raise ValueError("reference must match the target backbone")
        samples, target = gauge_fixed_backbone_residuals(
            samples, target, reference, atom_mask
        )

    batch, sample_count, length, atoms, xyz = samples.shape
    flattened_samples = samples.reshape(batch, sample_count, length, atoms * xyz)
    flattened_target = target.reshape(batch, length, atoms * xyz)
    coordinate_support = jnp.broadcast_to(
        jnp.asarray(atom_mask, dtype=bool)[..., None], target.shape
    )
    support = coordinate_support.reshape(batch, length, atoms * xyz)
    scale_keys = jax.random.split(key, len(subset_sizes))

    metrics, subset_scores = {}, []
    for size, count, scale_key in zip(subset_sizes, subset_counts, scale_keys):
        if size == 1:
            # Enumerate every residue at the marginal scale: it is cheap and
            # removes Monte Carlo noise from half of the composite objective.
            accuracy, diversity = _windowed_profile_energy_terms(
                flattened_samples, flattened_target, support, 1
            )
        else:
            accuracy, diversity = _random_subset_profile_energy_terms(
                flattened_samples, flattened_target, support,
                scale_key, size, count,
            )
        score = (accuracy - 0.5 * diversity).mean()
        prefix = f"coordinate_subset_es_s{size}"
        metrics[prefix] = score
        metrics[f"{prefix}_accuracy"] = accuracy.mean()
        metrics[f"{prefix}_diversity"] = diversity.mean()
        subset_scores.append(score)

    global_accuracy, global_diversity = _masked_joint_energy_terms(
        samples, target, coordinate_support
    )
    global_score = (global_accuracy - 0.5 * global_diversity).mean()
    intermediate = (
        jnp.mean(jnp.stack(subset_scores[1:]))
        if len(subset_scores) > 1 else global_score
    )
    score = (
        marginal_weight * subset_scores[0]
        + intermediate_weight * intermediate
        + global_weight * global_score
    )
    metrics.update(
        coordinate_es_global=global_score,
        coordinate_es_global_accuracy=global_accuracy.mean(),
        coordinate_es_global_diversity=global_diversity.mean(),
        random_subset_coordinate_es=score,
        multiscale_coordinate_es=score,
    )
    return score, metrics


def sparse_contact_backbone_energy_score(
    samples,
    target,
    atom_mask,
    reference,
    neighbours=BACKBONE_CONTACT_NEIGHBOURS,
):
    """Mean two-residue Energy Score on AF3-reference k-NN rank shells.

    Graph construction uses only predicted C-alpha coordinates.  Each directed
    edge jointly scores both residues' valid N-CA-C-O residual coordinates,
    with the same RMS normalization used by the global Energy Score.  Scores
    are averaged within disjoint neighbour-rank shells and then equally across
    shells.  Thus extending the maximum k does not repeatedly count nearer
    edges or reduce their scale-family weight.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1] or reference.shape != target.shape:
        raise ValueError("Masks and reference must match the target backbone")
    if (
        not neighbours
        or any(k <= 0 or k >= samples.shape[2] for k in neighbours)
        or any(left >= right for left, right in zip(neighbours, neighbours[1:]))
    ):
        raise ValueError(
            "neighbour boundaries must be strictly increasing and lie in "
            "[1, padded length)"
        )

    batch, sample_count, length, atoms, xyz = samples.shape
    residue_valid = jnp.asarray(atom_mask, dtype=bool).any(axis=-1)
    ca = reference[..., 1, :]
    squared_distance = jnp.sum(
        (ca[:, :, None, :] - ca[:, None, :, :]) ** 2, axis=-1
    )
    candidate = residue_valid[:, :, None] & residue_valid[:, None, :]
    candidate &= ~jnp.eye(length, dtype=bool)[None]
    ranked_distance = jnp.where(candidate, squared_distance, jnp.inf)
    ranked_neighbours = jnp.argsort(ranked_distance, axis=-1)[..., :neighbours[-1]]
    metrics, shell_scores = {}, []

    lower = 0
    for upper in neighbours:
        right = ranked_neighbours[..., lower:upper]
        width = upper - lower
        edge_valid = jnp.take_along_axis(candidate, right, axis=-1)

        def gather_sample(values, indices):
            return jax.vmap(lambda member: member[indices])(values)

        sample_left = samples[:, :, :, None]
        sample_left = jnp.broadcast_to(
            sample_left, (batch, sample_count, length, width, atoms, xyz)
        )
        sample_right = jax.vmap(gather_sample)(samples, right)
        edge_samples = jnp.stack((sample_left, sample_right), axis=-3)
        target_left = jnp.broadcast_to(
            target[:, :, None], (batch, length, width, atoms, xyz)
        )
        target_right = jax.vmap(lambda values, indices: values[indices])(
            target, right
        )
        edge_target = jnp.stack((target_left, target_right), axis=-3)
        mask_left = jnp.broadcast_to(
            atom_mask[:, :, None], (batch, length, width, atoms)
        )
        mask_right = jax.vmap(lambda values, indices: values[indices])(
            atom_mask, right
        )
        edge_support = jnp.stack((mask_left, mask_right), axis=-2)[..., None]
        edge_support = jnp.broadcast_to(edge_support, edge_target.shape)
        edge_support &= edge_valid[..., None, None, None]

        edge_count = length * width
        accuracy, diversity = _masked_joint_energy_terms(
            edge_samples.transpose(0, 2, 3, 1, 4, 5, 6).reshape(
                batch * edge_count, sample_count, 2, atoms, xyz
            ),
            edge_target.reshape(batch * edge_count, 2, atoms, xyz),
            edge_support.reshape(batch * edge_count, 2, atoms, xyz),
        )
        active = edge_valid.reshape(batch, edge_count)
        accuracy = _masked_average(
            accuracy.reshape(batch, edge_count), active, axes=(1,)
        )
        diversity = _masked_average(
            diversity.reshape(batch, edge_count), active, axes=(1,)
        )
        shell_score = (accuracy - 0.5 * diversity).mean()
        first_rank = lower + 1
        prefix = (
            f"backbone_contact_es_k{upper}"
            if first_rank == 1
            else f"backbone_contact_es_k{first_rank}_{upper}"
        )
        metrics[prefix] = shell_score
        metrics[f"{prefix}_accuracy"] = accuracy.mean()
        metrics[f"{prefix}_diversity"] = diversity.mean()
        shell_scores.append(shell_score)
        lower = upper

    score = jnp.mean(jnp.stack(shell_scores))
    metrics["sparse_contact_backbone_es"] = score
    return score, metrics


def covariance_backbone_energy_score(
    samples,
    target,
    atom_mask,
    key,
    *,
    pair_count=2048,
    exact_pairs=False,
    pair_chunk_size=1024,
    pair_weight=1.0,
    coordinate_scale=10.0,
    global_weight=1.0,
):
    """Marginal ES, off-diagonal second moments and global ES.

    Marginal and global Energy Scores use coordinates divided by one fixed
    physical scale and RMS Euclidean distances. The pair term isolates
    cross-residue second moments E[X_i X_j^T]. It uses the unbiased quadratic
    kernel score: distinct ensemble members estimate ||E[X_i X_j^T]||_F^2,
    avoiding the finite-ensemble variance penalty that would otherwise reward
    covariance collapse. The target-only constant is omitted, which changes
    neither gradients nor the optimum. The score is divided by the number of
    valid matrix entries and by scale**4, but never by the number of residue
    pairs. Training estimates the complete pair sum without bias; final
    evaluation enumerates it exactly in chunks.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if pair_count < 1 or pair_chunk_size < 1:
        raise ValueError("pair_count and pair_chunk_size must be positive")
    if pair_weight < 0 or global_weight < 0:
        raise ValueError("score weights must be non-negative")
    if coordinate_scale <= 0:
        raise ValueError("coordinate_scale must be positive")

    batch, sample_count, length, atoms, xyz = samples.shape
    flat_samples = (
        samples.reshape(batch, sample_count, length, atoms * xyz)
        / coordinate_scale
    )
    flat_target = target.reshape(batch, length, atoms * xyz) / coordinate_scale
    support = jnp.broadcast_to(atom_mask[..., None], target.shape).reshape(
        batch, length, atoms * xyz
    )
    residue_valid = support.any(axis=-1)

    marginal_accuracy, marginal_diversity = _masked_joint_energy_terms(
        flat_samples.transpose(0, 2, 1, 3).reshape(
            batch * length, sample_count, atoms * xyz
        ),
        flat_target.reshape(batch * length, atoms * xyz),
        support.reshape(batch * length, atoms * xyz),
    )
    marginal_active = residue_valid.reshape(batch * length)
    marginal_values = marginal_accuracy - 0.5 * marginal_diversity
    marginal_sum = jnp.where(marginal_active, marginal_values, 0).reshape(
        batch, length
    ).sum(axis=1)

    left, right = jnp.triu_indices(length, 1)
    pair_valid = residue_valid[:, left] & residue_valid[:, right]
    pair_totals = pair_valid.sum(axis=1)

    def score_pairs(pair_left, pair_right, active):
        if pair_left.ndim == 1:
            pair_left = jnp.broadcast_to(pair_left[None], (batch, pair_left.shape[0]))
            pair_right = jnp.broadcast_to(pair_right[None], (batch, pair_right.shape[0]))
        left_samples = jnp.take_along_axis(
            flat_samples, pair_left[:, None, :, None], axis=2
        )
        right_samples = jnp.take_along_axis(
            flat_samples, pair_right[:, None, :, None], axis=2
        )
        left_target = jnp.take_along_axis(
            flat_target, pair_left[..., None], axis=1
        )
        right_target = jnp.take_along_axis(
            flat_target, pair_right[..., None], axis=1
        )
        left_support = jnp.take_along_axis(
            support, pair_left[..., None], axis=1
        )
        right_support = jnp.take_along_axis(
            support, pair_right[..., None], axis=1
        )
        left_values = jnp.where(left_support[:, None], left_samples, 0.0)
        right_values = jnp.where(right_support[:, None], right_samples, 0.0)
        left_target_values = jnp.where(left_support, left_target, 0.0)
        right_target_values = jnp.where(right_support, right_target, 0.0)

        # <x_i^a (x_j^a)^T, x_i^b (x_j^b)^T>_F factorises into
        # <x_i^a,x_i^b> <x_j^a,x_j^b>.  Excluding a=b makes this an
        # unbiased U-statistic for ||E[X_i X_j^T]||_F^2.
        left_gram = jnp.einsum("bkmd,bqmd->bmkq", left_values, left_values)
        right_gram = jnp.einsum("bkmd,bqmd->bmkq", right_values, right_values)
        off_diagonal = 1.0 - jnp.eye(sample_count, dtype=samples.dtype)
        predicted_squared = (
            left_gram * right_gram * off_diagonal[None, None]
        ).sum(axis=(-2, -1)) / (sample_count * (sample_count - 1))

        left_cross = jnp.einsum(
            "bkmd,bmd->bkm", left_values, left_target_values
        )
        right_cross = jnp.einsum(
            "bkmd,bmd->bkm", right_values, right_target_values
        )
        predicted_target = (left_cross * right_cross).mean(axis=1)
        valid_entries = jnp.maximum(
            left_support.sum(axis=-1) * right_support.sum(axis=-1), 1
        )
        centered_score = (predicted_squared - 2.0 * predicted_target) / valid_entries
        return jnp.where(active, centered_score, 0.0)

    if exact_pairs:
        padding = (-len(left)) % pair_chunk_size
        padded_left = jnp.pad(left, (0, padding))
        padded_right = jnp.pad(right, (0, padding))
        padded_valid = jnp.pad(pair_valid, ((0, 0), (0, padding)))
        chunks = len(padded_left) // pair_chunk_size
        chunk_left = padded_left.reshape(chunks, pair_chunk_size)
        chunk_right = padded_right.reshape(chunks, pair_chunk_size)
        chunk_valid = padded_valid.reshape(batch, chunks, pair_chunk_size).transpose(1, 0, 2)

        def accumulate(total, values):
            chunk_l, chunk_r, active = values
            return total + score_pairs(chunk_l, chunk_r, active).sum(axis=1), None

        pair_sum, _ = jax.lax.scan(
            accumulate, jnp.zeros(batch, samples.dtype),
            (chunk_left, chunk_right, chunk_valid),
        )
    else:
        keys = jax.random.split(key, batch)
        logits = jnp.where(pair_valid, 0.0, -jnp.inf)
        selected = jax.vmap(
            lambda sample_key, values: jax.random.categorical(
                sample_key, values, shape=(pair_count,)
            )
        )(keys, logits)
        selected_left = left[selected]
        selected_right = right[selected]
        sampled = score_pairs(
            selected_left, selected_right, jnp.ones_like(selected, dtype=bool)
        )
        pair_sum = pair_totals * sampled.mean(axis=1)

    global_accuracy, global_diversity = _masked_joint_energy_terms(
        samples / coordinate_scale,
        target / coordinate_scale,
        jnp.broadcast_to(atom_mask[..., None], target.shape),
    )
    global_score = global_accuracy - 0.5 * global_diversity
    total = (
        marginal_sum
        + pair_weight * pair_sum
        + global_weight * global_score
    ).mean()
    metrics = {
        "coordinate_residue_sum_es": marginal_sum.mean(),
        "coordinate_pair_second_moment_centered_sum": pair_sum.mean(),
        "coordinate_pair_second_moment_centered_mean": (
            pair_sum / jnp.maximum(pair_totals, 1)
        ).mean(),
        "weighted_coordinate_pair_second_moment_centered": (
            pair_weight * pair_sum
        ).mean(),
        "coordinate_es_global": global_score.mean(),
        "covariance_coordinate_es": total,
    }
    return total, metrics


def moment_kernel_backbone_score(
    samples,
    target,
    atom_mask,
    *,
    first_order_weight=1.0,
    second_order_weight=1.0,
    coordinate_scale=10.0,
):
    """Unbiased score for the non-redundant first/second-moment kernel.

    The kernel is

    ``K(x, y) = w1 <x,y> + w2/2 <x,y>**2``.

    Masked backbone fields are flattened, but their outer products are never
    materialised.  Distinct ensemble members form the U-statistic for the
    model-model expectation.  The optimized score omits the target-only
    ``K(y, y)`` term, which has no effect on gradients or the optimum.  The
    complete empirical MMD score remains available as a diagnostic metric.
    Inputs are expected to have already been put in a common rigid gauge.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased moment-kernel score requires at least two samples")
    if first_order_weight < 0 or second_order_weight < 0:
        raise ValueError("Kernel weights must be non-negative")
    if coordinate_scale <= 0:
        raise ValueError("coordinate_scale must be positive")

    support = jnp.broadcast_to(atom_mask[..., None], target.shape)
    sample_values = jnp.where(support[:, None], samples / coordinate_scale, 0.0)
    target_values = jnp.where(support, target / coordinate_scale, 0.0)
    sample_values = sample_values.reshape(sample_values.shape[:2] + (-1,))
    target_values = target_values.reshape(target_values.shape[:1] + (-1,))

    gram = jnp.einsum("bkd,bqd->bkq", sample_values, sample_values)
    cross = jnp.einsum("bkd,bd->bk", sample_values, target_values)
    target_norm = jnp.einsum("bd,bd->b", target_values, target_values)
    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)

    def score_from_inner_products(model_model, model_target):
        model_expectation = (model_model * off_diagonal[None]).sum(axis=(1, 2))
        model_expectation /= count * (count - 1)
        return model_expectation - 2.0 * model_target.mean(axis=1)

    first_order = score_from_inner_products(gram, cross)
    second_order = 0.5 * score_from_inner_products(gram**2, cross**2)
    weighted_first = first_order_weight * first_order
    weighted_second = second_order_weight * second_order
    score = (weighted_first + weighted_second).mean()
    target_constant = (
        first_order_weight * target_norm
        + 0.5 * second_order_weight * target_norm**2
    ).mean()
    return score, {
        "moment_kernel_score": score,
        "moment_kernel_full_score": score + target_constant,
        "moment_kernel_target_constant": target_constant,
        "moment_kernel_first_order": first_order.mean(),
        "moment_kernel_second_order": second_order.mean(),
        "weighted_moment_kernel_first_order": weighted_first.mean(),
        "weighted_moment_kernel_second_order": weighted_second.mean(),
    }


def rms_backbone_energy_score(samples, target, atom_mask):
    """Global Energy Score with RMS Cartesian distances.

    Every Euclidean norm is divided by ``sqrt(D)``, where ``D`` is the number
    of valid Cartesian coordinates. Pairwise sample distances use Gram
    matrices, so no [B,K,K,D] difference tensor is materialised.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased Energy Score requires at least two samples")
    support = jnp.broadcast_to(atom_mask[..., None], target.shape)
    x = jnp.where(support[:, None], samples, 0.0).reshape(samples.shape[:2] + (-1,))
    y = jnp.where(support, target, 0.0).reshape(target.shape[:1] + (-1,))
    # Kernel distances are unchanged by translating every feature vector by
    # the observed target.  This centring avoids catastrophic cancellation
    # for long relative vectors while making the cross distance a norm.
    x = x - y[:, None]
    y = jnp.zeros_like(y)
    dimensions = jnp.maximum(support.sum(axis=(1, 2, 3)), 1).astype(samples.dtype)
    normalizer = jnp.sqrt(dimensions)
    accuracy = jnp.sqrt(jnp.sum((x - y[:, None]) ** 2, axis=-1) + 1e-12)
    accuracy /= normalizer[:, None]
    norms = jnp.sum(x**2, axis=-1)
    gram = jnp.einsum("bkd,bqd->bkq", x, x)
    distances = jnp.sqrt(jnp.maximum(
        norms[:, :, None] + norms[:, None, :] - 2.0 * gram, 0.0
    ) + 1e-12) / normalizer[:, None, None]
    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)
    diversity = (distances * off_diagonal[None]).sum(axis=(1, 2))
    diversity /= count * (count - 1)
    per_example = accuracy.mean(axis=1) - 0.5 * diversity
    score = per_example.mean()
    return score, {
        "rms_energy_score": score,
        "rms_energy_accuracy": accuracy.mean(),
        "rms_energy_diversity": diversity.mean(),
    }


def hermite4_backbone_score(
    samples,
    target,
    atom_mask,
    *,
    coordinate_scale=2.0,
    weights=(1.0, 1.0, 1.0, 1.0),
):
    """Order-1--4 Hermite MMD with full second-order covariance.

    Residuals are scaled only as ``u = residual / coordinate_scale``. For
    every order the model-model expectation is the off-diagonal U-statistic.
    Orders one and two use inner products; order two therefore retains all
    covariance entries through ``(u.T @ v)**2``. Orders three and four are
    diagonal Hermite features. All contractions are O(D) per sample pair and
    never materialise a D-by-D matrix.

    The returned optimization terms already include the requested per-example
    division by the number of valid Cartesian dimensions D.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased Hermite score requires at least two samples")
    if coordinate_scale <= 0:
        raise ValueError("coordinate_scale must be positive")
    if len(weights) != 4 or any(weight < 0 for weight in weights):
        raise ValueError("four non-negative Hermite weights are required")

    support = jnp.broadcast_to(atom_mask[..., None], target.shape)
    x = jnp.where(support[:, None], samples / coordinate_scale, 0.0)
    y = jnp.where(support, target / coordinate_scale, 0.0)
    x = x.reshape(x.shape[:2] + (-1,))
    y = y.reshape(y.shape[:1] + (-1,))
    dimensions = jnp.maximum(support.sum(axis=(1, 2, 3)), 1).astype(samples.dtype)
    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)

    def mmd(model_kernel, cross_kernel, target_kernel):
        model = (model_kernel * off_diagonal[None]).sum(axis=(1, 2))
        model /= count * (count - 1)
        return model - 2.0 * cross_kernel.mean(axis=1) + target_kernel

    gram = jnp.einsum("bkd,bqd->bkq", x, x)
    cross = jnp.einsum("bkd,bd->bk", x, y)
    target_norm = jnp.einsum("bd,bd->b", y, y)
    raw = [
        mmd(gram, cross, target_norm),
        0.5 * mmd(gram**2, cross**2, target_norm**2),
    ]
    h3_x = x**3 - 3.0 * x
    h3_y = y**3 - 3.0 * y
    raw.append((1.0 / 6.0) * mmd(
        jnp.einsum("bkd,bqd->bkq", h3_x, h3_x),
        jnp.einsum("bkd,bd->bk", h3_x, h3_y),
        jnp.einsum("bd,bd->b", h3_y, h3_y),
    ))
    h4_x = x**4 - 6.0 * x**2 + 3.0
    h4_y = y**4 - 6.0 * y**2 + 3.0
    # Mask again: H4(0)=3, while padded coordinates must contribute nothing.
    flat_support = support.reshape(support.shape[0], -1)
    h4_x = jnp.where(flat_support[:, None], h4_x, 0.0)
    h4_y = jnp.where(flat_support, h4_y, 0.0)
    raw.append((1.0 / 24.0) * mmd(
        jnp.einsum("bkd,bqd->bkq", h4_x, h4_x),
        jnp.einsum("bkd,bd->bk", h4_x, h4_y),
        jnp.einsum("bd,bd->b", h4_y, h4_y),
    ))
    raw_scores = jnp.stack([value.mean() for value in raw])
    normalized = jnp.stack([(value / dimensions).mean() for value in raw])
    weighted = normalized * jnp.asarray(weights, dtype=samples.dtype)
    score = weighted.sum()
    metrics = {"hermite4_score": score}
    for order in range(4):
        metrics[f"hermite_h{order + 1}_raw"] = raw_scores[order]
        metrics[f"hermite_h{order + 1}_normalized"] = normalized[order]
        metrics[f"weighted_hermite_h{order + 1}"] = weighted[order]
    return score, metrics, normalized


def moment4_backbone_score(
    samples,
    target,
    atom_mask,
    *,
    coordinate_scale=2.0,
    weights=(1.0, 1.0, 1.0, 1.0),
):
    """Full order-1--4 moment MMD with per-tensor-entry normalization.

    For order ``m`` the kernel is ``(<x, y> / D) ** m``, which is the
    inner product between the full moment tensors divided by ``D ** m``.
    Gram powers avoid materialising any order-2--4 tensor. Distinct ensemble
    members form the unbiased model-model U-statistic.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased moment score requires at least two samples")
    if coordinate_scale <= 0:
        raise ValueError("coordinate_scale must be positive")
    if len(weights) != 4 or any(weight < 0 for weight in weights):
        raise ValueError("four non-negative moment weights are required")

    support = jnp.broadcast_to(atom_mask[..., None], target.shape)
    x = jnp.where(support[:, None], samples / coordinate_scale, 0.0)
    y = jnp.where(support, target / coordinate_scale, 0.0)
    x = x.reshape(x.shape[:2] + (-1,))
    y = y.reshape(y.shape[:1] + (-1,))
    dimensions = jnp.maximum(support.sum(axis=(1, 2, 3)), 1).astype(samples.dtype)
    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)

    gram = jnp.einsum("bkd,bqd->bkq", x, x) / dimensions[:, None, None]
    cross = jnp.einsum("bkd,bd->bk", x, y) / dimensions[:, None]
    target_inner = jnp.einsum("bd,bd->b", y, y) / dimensions

    order_scores = []
    for order in range(1, 5):
        model = ((gram**order) * off_diagonal[None]).sum(axis=(1, 2))
        model /= count * (count - 1)
        cross_mean = (cross**order).mean(axis=1)
        target_term = target_inner**order
        order_scores.append((model - 2.0 * cross_mean + target_term).mean())

    order_scores = jnp.stack(order_scores)
    weighted = order_scores * jnp.asarray(weights, dtype=samples.dtype)
    score = weighted.sum()
    metrics = {"moment4_score": score}
    for order in range(4):
        metrics[f"moment_m{order + 1}"] = order_scores[order]
        metrics[f"weighted_moment_m{order + 1}"] = weighted[order]
    return score, metrics, order_scores


def mehler_kernel_backbone_score(
    samples,
    target,
    atom_mask,
    *,
    rho=0.5,
    coordinate_scale=10.0,
    coordinate_scales=None,
):
    """Unbiased score for a normalized all-order Mehler kernel mixture.

    After scaling a valid backbone field by ``coordinate_scale * sqrt(D)``,
    where ``D`` is its number of valid Cartesian coordinates, the kernel is

    ``k(x,y) = exp(-rho ||x-y||**2 / (2 (1-rho**2)))``.

    ``coordinate_scales`` optionally defines an equally weighted mixture of
    bandwidths. A positive mixture of Gaussian kernels remains characteristic,
    while narrow components retain gradients between nearby ensemble members
    and wide components retain gradients when the model is far from target.
    Distinct ensemble members give an unbiased model-model estimate. Inputs
    are expected to have already been put in a common rigid gauge.
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1]:
        raise ValueError("Atom mask must match the target residues and atoms")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased Mehler-kernel score requires at least two samples")
    if not 0.0 < rho < 1.0:
        raise ValueError("rho must lie strictly between zero and one")
    scales = (
        (coordinate_scale,)
        if coordinate_scales is None else tuple(coordinate_scales)
    )
    if not scales or any(scale <= 0 for scale in scales):
        raise ValueError("coordinate scales must contain positive values")

    support = jnp.broadcast_to(atom_mask[..., None], target.shape)
    valid_dimensions = jnp.maximum(support.sum(axis=(1, 2, 3)), 1)
    sample_values = jnp.where(support[:, None], samples, 0.0)
    target_values = jnp.where(support, target, 0.0)
    sample_values = sample_values.reshape(sample_values.shape[:2] + (-1,))
    target_values = target_values.reshape(target_values.shape[:1] + (-1,))
    dimension_normalizer = valid_dimensions.astype(samples.dtype)
    model_mean_squared_distance = jnp.sum(
        (sample_values[:, :, None] - sample_values[:, None, :]) ** 2,
        axis=-1,
    ) / dimension_normalizer[:, None, None]
    cross_mean_squared_distance = jnp.sum(
        (sample_values - target_values[:, None]) ** 2,
        axis=-1,
    ) / dimension_normalizer[:, None]

    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)
    bandwidth_factor = rho / (2.0 * (1.0 - rho**2))
    model_expectations, model_targets, scale_scores = [], [], []
    metrics = {}
    for scale in scales:
        model_kernel = jnp.exp(
            -bandwidth_factor * model_mean_squared_distance / scale**2
        )
        cross_kernel = jnp.exp(
            -bandwidth_factor * cross_mean_squared_distance / scale**2
        )
        model_expectation = (
            (model_kernel * off_diagonal[None]).sum(axis=(1, 2))
            / (count * (count - 1))
        )
        model_target = cross_kernel.mean(axis=1)
        scale_score = (model_expectation - 2.0 * model_target + 1.0).mean()
        label = f"{scale:g}".replace(".", "p")
        metrics[f"mehler_scale_{label}"] = scale_score
        metrics[f"mehler_scale_{label}_model_expectation"] = model_expectation.mean()
        metrics[f"mehler_scale_{label}_model_target"] = model_target.mean()
        model_expectations.append(model_expectation)
        model_targets.append(model_target)
        scale_scores.append(scale_score)

    model_expectation = jnp.stack(model_expectations).mean(axis=0)
    model_target = jnp.stack(model_targets).mean(axis=0)
    score = jnp.stack(scale_scores).mean()
    centered_score = score - 1.0
    metrics.update({
        "mehler_kernel_score": score,
        "mehler_kernel_full_score": score,
        "mehler_kernel_centered_score": centered_score,
        "mehler_kernel_target_constant": jnp.asarray(1.0, dtype=samples.dtype),
        "mehler_kernel_model_expectation": model_expectation.mean(),
        "mehler_kernel_model_target": model_target.mean(),
    })
    return score, metrics


def _mehler_feature_score(samples, target, support, rho, scales, prefix):
    """Mehler U-statistic for an arbitrary masked coordinate feature field."""
    support = jnp.asarray(support, dtype=bool)
    support = jnp.broadcast_to(support, target.shape)
    # A common translation leaves every kernel distance unchanged.  Centre on
    # the observed target before flattening to avoid catastrophic cancellation
    # in ||x||^2 + ||y||^2 - 2<x,y> for large relative-frame vectors.
    x = jnp.where(support[:, None], samples - target[:, None], 0.0).reshape(
        samples.shape[:2] + (-1,)
    )
    y = jnp.zeros(target.shape[:1] + (x.shape[-1],), dtype=target.dtype)
    dimensions = jnp.maximum(support.reshape(support.shape[0], -1).sum(axis=1), 1)
    dimensions = dimensions.astype(samples.dtype)
    xx = (
        jnp.sum(x**2, axis=-1)[:, :, None]
        + jnp.sum(x**2, axis=-1)[:, None, :]
        - 2.0 * jnp.einsum("bkd,bqd->bkq", x, x)
    ) / dimensions[:, None, None]
    xy = (
        jnp.sum(x**2, axis=-1) + jnp.sum(y**2, axis=-1)[:, None]
        - 2.0 * jnp.einsum("bkd,bd->bk", x, y)
    ) / dimensions[:, None]
    xx, xy = jnp.maximum(xx, 0.0), jnp.maximum(xy, 0.0)
    count = samples.shape[1]
    off_diagonal = 1.0 - jnp.eye(count, dtype=samples.dtype)
    factor = rho / (2.0 * (1.0 - rho**2))
    scores, model_terms, target_terms, metrics = [], [], [], {}
    for scale in scales:
        model_kernel = jnp.exp(-factor * xx / scale**2)
        cross_kernel = jnp.exp(-factor * xy / scale**2)
        model = (model_kernel * off_diagonal[None]).sum(axis=(1, 2))
        model /= count * (count - 1)
        cross = cross_kernel.mean(axis=1)
        value = (model - 2.0 * cross + 1.0).mean()
        label = f"{scale:g}".replace(".", "p")
        metrics[f"{prefix}_scale_{label}"] = value
        scores.append(value)
        model_terms.append(model)
        target_terms.append(cross)
    score = jnp.stack(scores).mean()
    metrics.update({
        f"{prefix}_score": score,
        f"{prefix}_model_expectation": jnp.stack(model_terms).mean(),
        f"{prefix}_model_target": jnp.stack(target_terms).mean(),
        f"{prefix}_valid_dimensions": dimensions.mean(),
    })
    return score, metrics


def structural_mehler_backbone_score(
    samples,
    target,
    reference,
    atom_mask,
    *,
    rho=0.5,
    coordinate_scales=(0.25, 0.5, 1.0, 2.0, 4.0),
    local_cutoff=15.0,
    local_neighbors=32,
    pair_local_neighbors=16,
):
    """Coordinate-only local-distance and residue-frame Mehler scores.

    Local features are continuous C-alpha distance changes on reference
    neighbours. Pair features are relative C-alpha vectors represented in
    the sample's differentiable N-CA-C residue frame.  The latter is the
    coordinate field whose Monte Carlo norm gives directional PAE.  A fixed
    set of sequence offsets supplements spatial neighbours with long-range
    pairs, keeping memory O(B K L N), rather than O(B K L^2).
    """
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if reference.shape != target.shape or atom_mask.shape != target.shape[:-1]:
        raise ValueError("Reference and atom mask must match the target")
    if samples.shape[1] < 2:
        raise ValueError("Unbiased Mehler score requires at least two samples")
    if not 0.0 < rho < 1.0:
        raise ValueError("rho must lie strictly between zero and one")
    scales = tuple(coordinate_scales)
    if not scales or any(scale <= 0 for scale in scales):
        raise ValueError("coordinate scales must contain positive values")
    length = samples.shape[2]
    if not 1 <= pair_local_neighbors <= local_neighbors < length:
        raise ValueError("neighbour counts must be positive and smaller than length")

    absolute_samples = reference[:, None] + samples
    absolute_target = reference + target
    sample_ca, target_ca, reference_ca = (
        absolute_samples[..., 1, :], absolute_target[..., 1, :], reference[..., 1, :]
    )
    residue_mask = atom_mask[..., 1]
    reference_squared = jnp.sum(
        (reference_ca[:, :, None] - reference_ca[:, None, :]) ** 2, axis=-1
    )
    pair_valid = residue_mask[:, :, None] & residue_mask[:, None, :]
    identity = jnp.eye(length, dtype=bool)[None]
    ranking = jnp.where(pair_valid & ~identity, -reference_squared, -jnp.inf)
    _, nearest = jax.lax.top_k(ranking, local_neighbors)

    def gather(values, indices):
        return jax.vmap(lambda value, index: value[..., index, :])(values, indices)

    local_sample_ca = gather(sample_ca, nearest)
    local_target_ca = gather(target_ca, nearest)
    local_reference_squared = jnp.take_along_axis(reference_squared, nearest, axis=2)
    local_support = (
        residue_mask[:, :, None]
        & jnp.take_along_axis(residue_mask[:, None, :], nearest, axis=2)
        & (local_reference_squared <= local_cutoff**2)
    )
    # Padded query rows can gather another padded coordinate, yielding an
    # exact zero vector. Although those rows are masked below, the derivative
    # of the Euclidean norm at zero is undefined and contaminates the whole
    # backward pass. Use the same smooth norm convention as the coordinate
    # scores; the 1e-6 forward offset is irrelevant on unsupported entries.
    sample_local_delta = local_sample_ca - sample_ca[:, :, :, None]
    target_local_delta = local_target_ca - target_ca[:, :, None]
    sample_local_distances = jnp.sqrt(
        jnp.sum(sample_local_delta**2, axis=-1) + 1e-12
    )
    target_local_distances = jnp.sqrt(
        jnp.sum(target_local_delta**2, axis=-1) + 1e-12
    )
    local_score, local_metrics = _mehler_feature_score(
        sample_local_distances, target_local_distances, local_support,
        rho, scales, "local_distance_mehler",
    )

    offsets = jnp.asarray((-1, 1, -2, 2, -4, 4, -8, 8,
                           -16, 16, -32, 32, -64, 64, -128, 128))
    residue_index = jnp.arange(length)[:, None]
    offset_index = residue_index + offsets[None]
    offset_valid = (offset_index >= 0) & (offset_index < length)
    offset_index = jnp.clip(offset_index, 0, length - 1)
    offset_index = jnp.broadcast_to(offset_index[None], (samples.shape[0],) + offset_index.shape)
    pair_indices = jnp.concatenate((nearest[..., :pair_local_neighbors], offset_index), axis=-1)
    pair_offset_valid = jnp.concatenate((
        jnp.ones(nearest[..., :pair_local_neighbors].shape, dtype=bool),
        jnp.broadcast_to(offset_valid[None], offset_index.shape),
    ), axis=-1)
    pair_sample_ca = gather(sample_ca, pair_indices)
    pair_target_ca = gather(target_ca, pair_indices)
    measured_valid = jnp.take_along_axis(residue_mask[:, None, :], pair_indices, axis=2)
    sample_frames, sample_frame_valid = af3_backbone_frames(
        absolute_samples, atom_mask[:, None], 1e-8, jnp
    )
    target_frames, target_frame_valid = af3_backbone_frames(
        absolute_target, atom_mask, 1e-8, jnp
    )
    sample_relative = pair_sample_ca - sample_ca[:, :, :, None]
    target_relative = pair_target_ca - target_ca[:, :, None]
    sample_local_vectors = jnp.einsum("bklca,bklnc->bklna", sample_frames, sample_relative)
    target_local_vectors = jnp.einsum("blca,blnc->blna", target_frames, target_relative)
    pair_support = (
        residue_mask[:, :, None] & measured_valid & pair_offset_valid
        & target_frame_valid[:, :, None]
        & sample_frame_valid.all(axis=1)[:, :, None]
    )
    pair_score, pair_metrics = _mehler_feature_score(
        sample_local_vectors, target_local_vectors, pair_support[..., None],
        rho, scales, "pair_frame_mehler",
    )
    return local_score, pair_score, {**local_metrics, **pair_metrics}


def spatial_multiscale_backbone_energy_score(
    samples, target, atom_mask, reference, radii=(4.0, 8.0, 16.0, 32.0),
):
    """Equal-weight Energy Score on spatially smoothed coordinate fields."""
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,A,3] and target [B,L,A,3]")
    if atom_mask.shape != target.shape[:-1] or reference.shape != target.shape:
        raise ValueError("Masks and reference must match the target backbone")
    if not radii or any(radius <= 0 for radius in radii):
        raise ValueError("spatial radii must be positive")
    samples, target = gauge_fixed_backbone_residuals(
        samples, target, reference, atom_mask
    )
    residue_valid = jnp.asarray(atom_mask, dtype=bool).any(axis=-1)
    ca = reference[..., 1, :]
    squared_distance = jnp.sum(
        (ca[:, :, None] - ca[:, None, :]) ** 2, axis=-1
    )
    pair_valid = residue_valid[:, :, None] & residue_valid[:, None, :]
    support = jnp.broadcast_to(
        jnp.asarray(atom_mask, dtype=bool)[..., None], target.shape
    )
    projections = [("atomic", samples, target, support)]
    for radius in radii:
        weights = jnp.where(
            pair_valid, jnp.exp(-0.5 * squared_distance / radius**2), 0
        )
        weights /= jnp.maximum(weights.sum(axis=-1, keepdims=True), 1e-8)
        projections.append((
            f"r{int(radius)}",
            jnp.einsum("bij,bkjac->bkiac", weights, samples),
            jnp.einsum("bij,bjac->biac", weights, target),
            support,
        ))
    metrics, scores = {}, []
    for name, projected_samples, projected_target, projected_support in projections:
        accuracy, diversity = _masked_joint_energy_terms(
            projected_samples, projected_target, projected_support
        )
        score = (accuracy - 0.5 * diversity).mean()
        metrics[f"spatial_coordinate_es_{name}"] = score
        metrics[f"spatial_coordinate_es_{name}_accuracy"] = accuracy.mean()
        metrics[f"spatial_coordinate_es_{name}_diversity"] = diversity.mean()
        scores.append(score)
    total = jnp.mean(jnp.stack(scores))
    metrics["multiscale_coordinate_es"] = total
    return total, metrics


def backbone_geometry_mae(samples, target, reference, atom_mask, backbone_mask):
    """Per-sample MAE of consecutive-residue backbone distances.

    Intra-residue geometry is fixed by the rigid decoder.  This regularizer
    therefore scores only the 4x4 cross-atom distances of valid peptide links
    and, unlike a CRPS, never rewards diversity in chemically constrained
    geometry.
    """
    sample_coordinates = reference[:, None] + samples
    target_coordinates = reference + target
    sample_delta = (
        sample_coordinates[:, :, :-1, :, None, :]
        - sample_coordinates[:, :, 1:, None, :, :]
    )
    target_delta = (
        target_coordinates[:, :-1, :, None, :]
        - target_coordinates[:, 1:, None, :, :]
    )
    sample_squared = jnp.sum(sample_delta**2, axis=-1)
    target_squared = jnp.sum(target_delta**2, axis=-1)
    sample_distances = jnp.sqrt(sample_squared + 1e-12)
    target_distances = jnp.sqrt(target_squared + 1e-12)
    support = (
        jnp.asarray(backbone_mask, dtype=bool)[..., None, None]
        & atom_mask[:, :-1, :, None]
        & atom_mask[:, 1:, None, :]
    )
    per_sample_error = jnp.abs(
        sample_distances - target_distances[:, None]
    ) / 10.0
    sample_support = support[:, None]
    per_sample_mae = _masked_average(
        per_sample_error, sample_support, axes=(2, 3, 4)
    )
    score = per_sample_mae.mean()

    expected_distances = sample_distances.mean(axis=1)
    absolute_error = jnp.abs(expected_distances - target_distances)
    peptide_support = support[..., 2, 0]
    ca_support = support[..., 1, 1]
    peptide_mae = _masked_average(
        absolute_error[..., 2, 0], peptide_support, axes=(1,)
    ).mean()
    ca_mae = _masked_average(
        absolute_error[..., 1, 1], ca_support, axes=(1,)
    ).mean()
    return score, {
        "backbone_geometry_mae": score,
        "backbone_inter_geometry_mae": score,
        "peptide_cn_mae": peptide_mae,
        # Penalize each member before averaging; opposing errors cannot cancel.
        "peptide_cn_sample_mae": _masked_average(
            per_sample_error[..., 2, 0] * 10.0,
            peptide_support[:, None], axes=(2,),
        ).mean(),
        "ca_link_mae": ca_mae,
    }


def pair_pae_crps(samples, target, reference, mask, backbone_mask=None):
    """Marginal CRPS of directed local-frame pair errors (PAE observable)."""
    sample_pae, support = pae_proxy_matrix(
        reference[:, None] + samples,
        reference,
        mask=mask,
        backbone_mask=backbone_mask,
        array_module=jnp,
    )
    target_pae, _ = pae_proxy_matrix(
        reference + target,
        reference,
        mask=mask,
        backbone_mask=backbone_mask,
        array_module=jnp,
    )
    accuracy, diversity = _crps_terms(
        sample_pae / 10.0,
        target_pae / 10.0,
        support,
    )
    score = (accuracy - 0.5 * diversity).mean()
    return score, {
        "pair_pae_crps": score,
        "pair_pae_crps_accuracy": accuracy.mean(),
        "pair_pae_crps_diversity": diversity.mean(),
    }


def joint_pae_energy_score(
    samples, target, reference, mask, backbone_mask=None
):
    """Joint Energy Score on the complete directional C-alpha PAE matrix."""
    sample_pae, support = pae_proxy_matrix(
        reference[:, None] + samples,
        reference,
        mask=mask,
        backbone_mask=backbone_mask,
        array_module=jnp,
    )
    target_pae, _ = pae_proxy_matrix(
        reference + target,
        reference,
        mask=mask,
        backbone_mask=backbone_mask,
        array_module=jnp,
    )
    scaled_samples = sample_pae / 10.0
    scaled_target = target_pae / 10.0
    accuracy, diversity = _masked_joint_energy_terms(
        scaled_samples, scaled_target, support
    )
    score = (accuracy - 0.5 * diversity).mean()

    marginal_accuracy, marginal_diversity = _crps_terms(
        scaled_samples, scaled_target, support
    )
    marginal_score = (marginal_accuracy - 0.5 * marginal_diversity).mean()
    global_score, global_accuracy, global_diversity = _global_mean_crps(
        scaled_samples, scaled_target, support
    )
    macro_rho = _masked_spearman(
        scaled_samples.mean(axis=1), scaled_target, support
    )
    scale_metrics = {}
    for window_size in MULTISCALE_WINDOWS:
        window_accuracy, window_diversity = _windowed_matrix_energy_terms(
            scaled_samples, scaled_target, support, window_size
        )
        prefix = f"pae_es_w{window_size}"
        scale_metrics[prefix] = (
            window_accuracy - 0.5 * window_diversity
        ).mean()
        scale_metrics[f"{prefix}_accuracy"] = window_accuracy.mean()
        scale_metrics[f"{prefix}_diversity"] = window_diversity.mean()
    multiscale_score = jnp.mean(jnp.stack(
        [scale_metrics[f"pae_es_w{size}"] for size in MULTISCALE_WINDOWS]
        + [score]
    ))
    return score, {
        "joint_pae_es": score,
        "joint_pae_es_accuracy": accuracy.mean(),
        "joint_pae_es_diversity": diversity.mean(),
        "pair_pae_crps": marginal_score,
        "pair_pae_crps_accuracy": marginal_accuracy.mean(),
        "pair_pae_crps_diversity": marginal_diversity.mean(),
        "global_pae_crps": global_score,
        "global_pae_crps_accuracy": global_accuracy,
        "global_pae_crps_diversity": global_diversity,
        "pae_macro_rho": macro_rho,
        "multiscale_pae_es": multiscale_score,
        **scale_metrics,
    }


def backbone_pair_pae_crps(samples, target, reference, atom_mask):
    """Exact PAE CRPS, balanced first by frame and then by protein."""
    sample_pae, support = backbone_pae_matrix(
        reference[:, None] + samples,
        reference,
        atom_mask=atom_mask,
        array_module=jnp,
    )
    target_pae, _ = backbone_pae_matrix(
        reference + target,
        reference,
        atom_mask=atom_mask,
        array_module=jnp,
    )
    accuracy, diversity = _elementwise_crps_terms(
        sample_pae / 10.0, target_pae / 10.0
    )
    frame_accuracy = _masked_average(accuracy, support, axes=(2,))
    frame_diversity = _masked_average(diversity, support, axes=(2,))
    frame_support = support.any(axis=2)
    protein_accuracy = _masked_average(frame_accuracy, frame_support, axes=(1,))
    protein_diversity = _masked_average(frame_diversity, frame_support, axes=(1,))
    score = (protein_accuracy - 0.5 * protein_diversity).mean()
    return score, {
        "pair_pae_crps": score,
        "pair_pae_crps_macro": score,
        "pair_pae_crps_accuracy": protein_accuracy.mean(),
        "pair_pae_crps_diversity": protein_diversity.mean(),
    }


def joint_backbone_pae_energy_score(samples, target, reference, atom_mask):
    """Energy Score on each protein's complete directional PAE matrix.

    PAE values are scaled by 10 Angstrom as in the marginal CRPS. The joint
    Euclidean distance is normalised by the square root of the number of valid
    directed pairs, retaining equal protein weight across sequence lengths.
    Marginal PAE CRPS is returned for diagnostics only.
    """
    sample_pae, support = backbone_pae_matrix(
        reference[:, None] + samples,
        reference,
        atom_mask=atom_mask,
        array_module=jnp,
    )
    target_pae, _ = backbone_pae_matrix(
        reference + target,
        reference,
        atom_mask=atom_mask,
        array_module=jnp,
    )
    scaled_samples = sample_pae / 10.0
    scaled_target = target_pae / 10.0
    accuracy, diversity = _masked_joint_energy_terms(
        scaled_samples, scaled_target, support
    )
    score = (accuracy - 0.5 * diversity).mean()

    marginal_accuracy, marginal_diversity = _elementwise_crps_terms(
        scaled_samples, scaled_target
    )
    frame_accuracy = _masked_average(marginal_accuracy, support, axes=(2,))
    frame_diversity = _masked_average(marginal_diversity, support, axes=(2,))
    frame_support = support.any(axis=2)
    protein_accuracy = _masked_average(frame_accuracy, frame_support, axes=(1,))
    protein_diversity = _masked_average(frame_diversity, frame_support, axes=(1,))
    marginal_score = (protein_accuracy - 0.5 * protein_diversity).mean()
    global_score, global_accuracy, global_diversity = _global_mean_crps(
        scaled_samples, scaled_target, support
    )
    macro_rho = _masked_spearman(
        scaled_samples.mean(axis=1), scaled_target, support
    )
    scale_metrics = {}
    for window_size in MULTISCALE_WINDOWS:
        window_accuracy, window_diversity = _windowed_matrix_energy_terms(
            scaled_samples, scaled_target, support, window_size
        )
        prefix = f"pae_es_w{window_size}"
        scale_metrics[prefix] = (
            window_accuracy - 0.5 * window_diversity
        ).mean()
        scale_metrics[f"{prefix}_accuracy"] = window_accuracy.mean()
        scale_metrics[f"{prefix}_diversity"] = window_diversity.mean()
    multiscale_score = jnp.mean(jnp.stack(
        [scale_metrics[f"pae_es_w{size}"] for size in MULTISCALE_WINDOWS]
        + [score]
    ))
    return score, {
        "joint_pae_es": score,
        "joint_pae_es_accuracy": accuracy.mean(),
        "joint_pae_es_diversity": diversity.mean(),
        "pair_pae_crps": marginal_score,
        "pair_pae_crps_macro": marginal_score,
        "pair_pae_crps_accuracy": protein_accuracy.mean(),
        "pair_pae_crps_diversity": protein_diversity.mean(),
        "global_pae_crps": global_score,
        "global_pae_crps_accuracy": global_accuracy,
        "global_pae_crps_diversity": global_diversity,
        "pae_macro_rho": macro_rho,
        "multiscale_pae_es": multiscale_score,
        **scale_metrics,
    }




def soft_lddt_crps(
    samples,
    target,
    mask,
    reference,
):
    """Threshold-resolved CRPS of soft-lDDT error over valid residues.

    The four 0.5, 1, 2 and 4 Angstrom threshold channels are scored
    independently before averaging. Ensemble members and the observation use
    contacts fixed by the AF3 reference.
    """
    if samples.ndim != 4 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,3] and target [B,L,3]")
    if reference.shape != target.shape or mask.shape != target.shape[:2]:
        raise ValueError("Reference and mask must match the target")

    proxy_samples, _ = lddt_proxy_threshold_profile(
        reference[:, None] + samples,
        reference,
        mask=mask,
        temperature=0.1,
        array_module=jnp,
    )
    proxy_target, proxy_active = lddt_proxy_threshold_profile(
        reference + target,
        reference,
        mask=mask,
        temperature=0.1,
        array_module=jnp,
    )
    threshold_support = jnp.broadcast_to(proxy_active[..., None], proxy_target.shape)
    proxy_mean, proxy_diversity = _crps_terms(
        proxy_samples,
        proxy_target,
        threshold_support,
    )
    proxy_score = (proxy_mean - 0.5 * proxy_diversity).mean()
    return proxy_score, {
        "soft_lddt_crps": proxy_score,
        "soft_lddt_crps_accuracy": proxy_mean.mean(),
        "soft_lddt_crps_diversity": proxy_diversity.mean(),
    }


def _log_soft_lddt_crps(proxy_samples, proxy_target, active, scale=0.02):
    """Proper marginal CRPS emphasising small residue-level lDDT errors."""
    normalizer = jnp.log1p(1.0 / scale)
    sample_error = jnp.log1p(proxy_samples.mean(axis=-1) / scale) / normalizer
    target_error = jnp.log1p(proxy_target.mean(axis=-1) / scale) / normalizer
    accuracy, diversity = _crps_terms(sample_error, target_error, active)
    score = (accuracy - 0.5 * diversity).mean()
    return score, accuracy.mean(), diversity.mean()


def joint_soft_lddt_energy_score(samples, target, mask, reference):
    """Energy Score on the complete residue-by-threshold soft-lDDT profile.

    Every valid ``[residue, threshold]`` component is scored jointly. Distances
    are divided by the square root of the number of supported components, so
    proteins of different lengths retain equal weight. Marginal CRPS is
    returned as a diagnostic, but does not contribute to the joint score.
    """
    if samples.ndim != 4 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,3] and target [B,L,3]")
    if reference.shape != target.shape or mask.shape != target.shape[:2]:
        raise ValueError("Reference and mask must match the target")

    proxy_samples, _ = lddt_proxy_threshold_profile(
        reference[:, None] + samples,
        reference,
        mask=mask,
        temperature=0.1,
        array_module=jnp,
    )
    proxy_target, proxy_active = lddt_proxy_threshold_profile(
        reference + target,
        reference,
        mask=mask,
        temperature=0.1,
        array_module=jnp,
    )
    support = jnp.broadcast_to(proxy_active[..., None], proxy_target.shape)
    accuracy, diversity = _masked_joint_energy_terms(
        proxy_samples, proxy_target, support
    )
    score = (accuracy - 0.5 * diversity).mean()

    marginal_accuracy, marginal_diversity = _crps_terms(
        proxy_samples, proxy_target, support
    )
    marginal_score = (marginal_accuracy - 0.5 * marginal_diversity).mean()
    global_score, global_accuracy, global_diversity = _global_mean_crps(
        proxy_samples, proxy_target, support
    )
    log_score, log_accuracy, log_diversity = _log_soft_lddt_crps(
        proxy_samples, proxy_target, proxy_active
    )
    macro_rho = _masked_spearman(
        proxy_samples.mean(axis=(1, 3)),
        proxy_target.mean(axis=2),
        proxy_active,
    )
    scale_metrics = {}
    for window_size in MULTISCALE_WINDOWS:
        window_accuracy, window_diversity = _windowed_profile_energy_terms(
            proxy_samples, proxy_target, support, window_size
        )
        prefix = f"soft_lddt_es_w{window_size}"
        scale_metrics[prefix] = (
            window_accuracy - 0.5 * window_diversity
        ).mean()
        scale_metrics[f"{prefix}_accuracy"] = window_accuracy.mean()
        scale_metrics[f"{prefix}_diversity"] = window_diversity.mean()
    multiscale_score = jnp.mean(jnp.stack(
        [scale_metrics[f"soft_lddt_es_w{size}"] for size in MULTISCALE_WINDOWS]
        + [score]
    ))
    return score, {
        "joint_soft_lddt_es": score,
        "joint_soft_lddt_es_accuracy": accuracy.mean(),
        "joint_soft_lddt_es_diversity": diversity.mean(),
        "soft_lddt_crps": marginal_score,
        "soft_lddt_crps_accuracy": marginal_accuracy.mean(),
        "soft_lddt_crps_diversity": marginal_diversity.mean(),
        "global_soft_lddt_crps": global_score,
        "global_soft_lddt_crps_accuracy": global_accuracy,
        "global_soft_lddt_crps_diversity": global_diversity,
        "log_soft_lddt_crps": log_score,
        "log_soft_lddt_crps_accuracy": log_accuracy,
        "log_soft_lddt_crps_diversity": log_diversity,
        "soft_lddt_macro_rho": macro_rho,
        "multiscale_soft_lddt_es": multiscale_score,
        **scale_metrics,
    }


def joint_backbone_lddt_energy_score(samples, target, reference, atom_mask):
    """Joint Energy Score on the complete N-CA-C-O atom-by-threshold profile."""
    if samples.ndim != 5 or target.shape != samples.shape[:1] + samples.shape[2:]:
        raise ValueError("Expected samples [B,K,L,4,3] and target [B,L,4,3]")
    if reference.shape != target.shape or atom_mask.shape != target.shape[:-1]:
        raise ValueError("Reference and atom mask must match the target")
    proxy_samples, _ = backbone_lddt_threshold_profile(
        reference[:, None] + samples,
        reference,
        atom_mask=atom_mask,
        temperature=0.05,
        array_module=jnp,
    )
    proxy_target, active = backbone_lddt_threshold_profile(
        reference + target,
        reference,
        atom_mask=atom_mask,
        temperature=0.05,
        array_module=jnp,
    )
    support = jnp.broadcast_to(active[..., None], proxy_target.shape)
    accuracy, diversity = _masked_joint_energy_terms(
        proxy_samples, proxy_target, support
    )
    score = (accuracy - 0.5 * diversity).mean()
    marginal_accuracy, marginal_diversity = _crps_terms(
        proxy_samples, proxy_target, support
    )
    marginal_score = (marginal_accuracy - 0.5 * marginal_diversity).mean()
    global_score, global_accuracy, global_diversity = _global_mean_crps(
        proxy_samples, proxy_target, support
    )
    log_score, log_accuracy, log_diversity = _log_soft_lddt_crps(
        proxy_samples, proxy_target, active
    )
    profile_samples = proxy_samples.reshape(
        proxy_samples.shape[:3] + (-1,)
    )
    profile_target = proxy_target.reshape(proxy_target.shape[:2] + (-1,))
    profile_support = support.reshape(support.shape[:2] + (-1,))
    scale_metrics = {}
    for window_size in MULTISCALE_WINDOWS:
        window_accuracy, window_diversity = _windowed_profile_energy_terms(
            profile_samples, profile_target, profile_support, window_size
        )
        prefix = f"soft_lddt_es_w{window_size}"
        scale_metrics[prefix] = (
            window_accuracy - 0.5 * window_diversity
        ).mean()
        scale_metrics[f"{prefix}_accuracy"] = window_accuracy.mean()
        scale_metrics[f"{prefix}_diversity"] = window_diversity.mean()
    multiscale_score = jnp.mean(jnp.stack(
        [scale_metrics[f"soft_lddt_es_w{size}"] for size in MULTISCALE_WINDOWS]
        + [score]
    ))
    return score, {
        "joint_soft_lddt_es": score,
        "joint_soft_lddt_es_accuracy": accuracy.mean(),
        "joint_soft_lddt_es_diversity": diversity.mean(),
        "soft_lddt_crps": marginal_score,
        "soft_lddt_crps_accuracy": marginal_accuracy.mean(),
        "soft_lddt_crps_diversity": marginal_diversity.mean(),
        "global_soft_lddt_crps": global_score,
        "global_soft_lddt_crps_accuracy": global_accuracy,
        "global_soft_lddt_crps_diversity": global_diversity,
        "log_soft_lddt_crps": log_score,
        "log_soft_lddt_crps_accuracy": log_accuracy,
        "log_soft_lddt_crps_diversity": log_diversity,
        "multiscale_soft_lddt_es": multiscale_score,
        **scale_metrics,
    }
