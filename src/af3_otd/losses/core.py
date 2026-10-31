"""Proper scoring rule for masked coordinate-residual fields."""

import jax
import jax.numpy as jnp
from af3_otd.geometry.confidence import (
    backbone_lddt_threshold_profile,
    backbone_pae_matrix,
    lddt_proxy_threshold_profile,
    pae_proxy_matrix,
)
from af3_otd.geometry.frames import trace_frames


# The tensors used for training are padded to 384 residues. Window 1 is the
# residue-wise endpoint; the remaining windows linearly approach the full field.
MULTISCALE_WINDOWS = (1, *range(32, 384, 32))
EDGE_SEQUENCE_LAGS = (1, 4, 16)
EDGE_CONTACT_CUTOFF = 15.0
EDGE_CONTACT_NEIGHBOURS = 8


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


def backbone_geometry_crps(samples, target, reference, atom_mask, backbone_mask):
    """CRPS of all 4x4 atom distances across consecutive residues.

    Intra-residue geometry is fixed by the rigid decoder. This term supervises
    the complementary inter-residue geometry, with topology and atom presence
    represented by separate masks.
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
    accuracy, diversity = _elementwise_crps_terms(
        sample_distances / 10.0, target_distances / 10.0
    )
    protein_accuracy = _masked_average(accuracy, support, axes=(1, 2, 3))
    protein_diversity = _masked_average(diversity, support, axes=(1, 2, 3))
    score = (protein_accuracy - 0.5 * protein_diversity).mean()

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
        "backbone_geometry_crps": score,
        "backbone_geometry_crps_accuracy": protein_accuracy.mean(),
        "backbone_geometry_crps_diversity": protein_diversity.mean(),
        "peptide_cn_mae": peptide_mae,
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
    }
