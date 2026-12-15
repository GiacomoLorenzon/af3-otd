"""Training and sampling for the single supported OTD-AF3 model."""

from __future__ import annotations

import csv
import inspect
import json
import shutil
import sys
from dataclasses import asdict, dataclass, replace
from pathlib import Path


from af3_otd.cuda import configure_cuda_toolkit

CUDA_TOOLKIT = configure_cuda_toolkit()

import jax
import jax.numpy as jnp
import numpy as np
import optax
from flax import serialization
from rich.console import Console
from rich.progress import (
    BarColumn,
    MofNCompleteColumn,
    Progress,
    TextColumn,
    TimeElapsedColumn,
    TimeRemainingColumn,
)

from af3_otd.io.data import RichProteinLoader, load_row, read_manifest
from af3_otd.losses import (
    backbone_geometry_mae,
    gauge_fixed_backbone_residuals,
    multiscale_backbone_energy_score,
    joint_backbone_lddt_energy_score,
    joint_backbone_pae_energy_score,
    joint_pae_energy_score,
    joint_residual_energy_score,
    joint_soft_lddt_energy_score,
    mehler_kernel_backbone_score,
    structural_mehler_backbone_score,
)
from af3_otd.model import init_params, sample_backbone_residuals, sample_residuals
from af3_otd.model.proposed import init_proposed_params, sample_proposed_backbone
from af3_otd.model.sparse_transformer import (
    init_sparse_transformer_params,
    sample_sparse_transformer_backbone,
)

ARRAY_KEYS = (
    "single",
    "pair",
    "tokens",
    "x_pred",
    "residual",
    "mask",
    "backbone_mask",
    "backbone_pred",
    "backbone_true",
    "backbone_residual",
    "backbone_atom_mask",
)


@dataclass(frozen=True)
class ModelConfig:
    architecture: str = "legacy"
    hidden_dim: int = 256
    latent_dim: int = 64
    decoder_layers: int = 2
    flow_width: int = 64
    flow_depth: int = 1
    flow_steps: int = 8
    pair_cnn_channels: int = 16
    pair_cnn_layers: int = 2
    pair_pointwise: bool = False
    pair_masked_convolution: bool = False
    pair_pooling_heads: int = 0
    pair_rich_initial_scale: float = 0.0
    pair_context_layers: int = 0
    pair_context_heads: int = 4
    pair_context_dim: int = 32
    pair_context_initial_scale: float = 0.01
    pair_stochastic_dim: int = 0
    pair_stochastic_initial_scale: float = 0.0
    pair_correlation_dim: int = 0
    pair_correlation_heads: int = 1
    pair_correlation_initial_scale: float = 0.0
    pair_correlation_value_initial_scale: float = 0.0
    joint_coordinate_latent_dim: int = 0
    joint_coordinate_layers: int = 2
    joint_coordinate_initial_scale: float = 0.05
    structural_flow_steps: int = 0
    structural_flow_base_scale: float = 0.1
    equivariant_coordinate_layers: int = 0
    pair_message_passing: bool = False
    pair_message_initial_scale: float = 0.1
    dropout_probability: float = 0.5
    dropout_temperature: float = 1.0
    global_dropout_fraction: float = 0.0
    shared_mode_rank: int = 0
    shared_mode_initial_scale: float = 0.01
    stochastic_pair_masks: bool = False
    pair_mask_probability: float = 0.5
    pair_mask_temperature: float = 1.0
    backbone_atoms: int = 4
    node_dim: int = 128
    edge_dim: int = 64
    aa_embedding_dim: int = 32
    sequence_separation_bins: int = 65
    radial_basis_size: int = 16
    radial_max_distance: float = 20.0
    encoder_layers: int = 2
    af3_direct_features: bool = False
    egnn_layers: int = 4
    otd_latent_dim: int = 16
    edge_otd_rank: int = 8
    spatial_cutoff: float = 15.0
    graph_neighbors: int = 32
    local_graph_neighbors: int = 0
    long_range_graph_neighbors: int = 0
    long_range_selection: str = "farthest_point"
    include_sequence_neighbours: bool = False
    transformer_blocks: int = 4
    attention_heads: int = 4
    conditional_flow: bool = False
    signed_regional: bool = False
    regional_l2: bool = False
    calibrated_otd: bool = False
    regional_heads: int = 1
    decoder_only_otd: bool = False
    decoder_otd_masks: bool = False
    local_otd_latent_dim: int = 0
    backbone_decoder: str = "rigid"
    learned_attention_masks: bool = True
    mask_blend: float = 1.0
    max_torsion_delta: float = 0.5


@dataclass(frozen=True)
class RunConfig:
    manifest: Path = Path("data/inference_200_30_50/manifest_af3.csv")
    output_dir: Path = Path(
        "runs/nodeedge_otd_spatialmultiscaleegnn_h128_e64_z16_r8_l4_n32_"
        "shells15_30_60_hybridstructuralmehler_"
        "coord35_kernel35_distance15_frame15_geometry15_"
        "gaugefixed_k24_n200_p510_e20_lr3e5_s0"
    )
    model: ModelConfig = ModelConfig(
        architecture="node_edge_otd_egnn",
        hidden_dim=128,
        latent_dim=16,
        decoder_layers=4,
        flow_width=128,
        flow_depth=2,
        pair_cnn_channels=32,
        pair_cnn_layers=3,
        pair_pointwise=False,
        pair_masked_convolution=False,
        pair_pooling_heads=0,
        pair_rich_initial_scale=0.0,
        pair_context_layers=0,
        pair_context_heads=4,
        pair_context_dim=32,
        pair_context_initial_scale=0.01,
        pair_stochastic_dim=0,
        pair_stochastic_initial_scale=0.0,
        pair_correlation_dim=0,
        pair_correlation_heads=1,
        pair_correlation_initial_scale=0.0,
        pair_correlation_value_initial_scale=0.0,
        joint_coordinate_latent_dim=0,
        structural_flow_steps=0,
        equivariant_coordinate_layers=0,
        pair_message_passing=False,
        pair_message_initial_scale=0.1,
        global_dropout_fraction=0.0,
        shared_mode_rank=0,
        shared_mode_initial_scale=0.01,
        backbone_atoms=4,
        radial_basis_size=32,
        radial_max_distance=60.0,
        otd_latent_dim=16,
        edge_otd_rank=8,
    )
    epochs: int = 20
    training_samples: int = 24
    evaluation_samples: int = 128
    validation_samples: int = 128
    validation_seed: int = 0
    training_probe_size: int = 0
    retain_training_state: bool = False
    pad_to: int = 510
    padding_buckets: tuple[int, ...] = ()
    excluded_training_ids: tuple[str, ...] = ()
    loader_workers: int = 0
    loader_prefetch: int = 1
    checkpoint_every: int = 10
    learning_rate: float = 3e-5
    gradient_clip_norm: float = 1.0
    learning_rate_decay_epochs: tuple[int, ...] = (10, 16)
    learning_rate_decay: float = 0.3
    learning_rate_decay_factors: tuple[float, ...] = ()
    coordinate_es_windows: tuple[int, ...] = (1, 4, 16)
    coordinate_es_marginal_weight: float = 0.25
    coordinate_es_intermediate_weight: float = 0.50
    coordinate_es_relative_weight: float = 0.0
    coordinate_es_spatial_weight: float = 0.0
    coordinate_es_global_weight: float = 0.25
    mehler_coordinate_scales: tuple[float, ...] = (0.5, 1.0, 2.0, 4.0)
    structural_coordinate_scales: tuple[float, ...] = (0.5, 1.0, 2.0, 4.0)
    lambda_coordinate_score: float = 0.35
    lambda_full_kernel: float = 0.35
    lambda_local_distance: float = 0.15
    lambda_pair_frame: float = 0.15
    lambda_backbone_geometry: float = 0.15
    lambda_kinetic: float = 0.0
    lambda_confidence: float = 0.0
    lambda_peptide_geometry: float = 0.0
    boundary_augmentation_probability: float = 0.0
    boundary_augmentation_max_trim: int = 8
    evaluate_test: bool = True
    seed: int = 0
    initial_checkpoint: Path | None = None
    freeze_warm_started_base: bool = False
    train_masks_only: bool = False


# This is the experiment. Change this object deliberately rather than building a
# second configuration language around it.
RUN = RunConfig()


def _batch(item):
    batch = {name: jnp.asarray(item[name])[None] for name in ARRAY_KEYS}
    if "backbone_pred_atom_mask" in item:
        batch["backbone_pred_atom_mask"] = jnp.asarray(item["backbone_pred_atom_mask"])[None]
    if "backbone_pred_links" in item:
        batch["backbone_pred_links"] = jnp.asarray(item["backbone_pred_links"])[None]
    return batch


def _augment_boundaries(batch, key, probability, max_trim):
    """Create artificial sequence boundaries without changing the target."""
    if probability <= 0.0 or max_trim <= 0:
        return batch
    gate_key, trim_key = jax.random.split(key)
    batch_size, padded_length = batch["mask"].shape
    apply = jax.random.bernoulli(gate_key, probability, (batch_size,))
    trims = jax.random.randint(
        trim_key, (batch_size, 2), 0, max_trim + 1
    )
    lengths = batch["mask"].sum(axis=1)
    left, right = trims[:, 0], trims[:, 1]
    safe = apply & (lengths - left - right >= 8)
    left = jnp.where(safe, left, 0)
    right = jnp.where(safe, right, 0)
    index = jnp.arange(padded_length)[None]
    augmented_mask = batch["mask"] & (index >= left[:, None]) & (
        index < (lengths - right)[:, None]
    )
    augmented = dict(batch)
    augmented["mask"] = augmented_mask
    augmented["backbone_atom_mask"] = (
        batch["backbone_atom_mask"] & augmented_mask[..., None]
    )
    augmented["backbone_mask"] = (
        batch["backbone_mask"]
        & augmented_mask[:, :-1]
        & augmented_mask[:, 1:]
    )
    return augmented


def _sample(parameters, batch, key, count, model, return_flow_loss=False):
    if model.decoder_only_otd and (model.mask_blend != 1 or not model.learned_attention_masks):
        raise ValueError("Exclusive decoder requires full OTD sampling")
    if not 0.0 <= model.mask_blend <= 1.0:
        raise ValueError("mask_blend must be in [0, 1]")
    if model.learned_attention_masks and model.mask_blend < 1.0:
        base = _sample(parameters, batch, key, 1,
                       replace(model, learned_attention_masks=False, mask_blend=1.0))
        if model.mask_blend == 0.0:
            coordinates = jnp.repeat(base[1], count, axis=1)
            return coordinates - batch["backbone_pred"][:, None], coordinates, base[2]
        stochastic = _sample(parameters, batch, key, count, replace(model, mask_blend=1.0))
        coordinates = (1.0 - model.mask_blend) * base[1] + model.mask_blend * stochastic[1]
        return coordinates - batch["backbone_pred"][:, None], coordinates, stochastic[2]
    if model.architecture in ("sparse_otd_transformer", "direct_af3_otd"):
        return sample_sparse_transformer_backbone(
            parameters, batch, key, num_samples=count, node_dim=model.node_dim,
            edge_dim=model.edge_dim,
            sequence_separation_bins=model.sequence_separation_bins,
            radial_basis_size=model.radial_basis_size,
            radial_max_distance=model.radial_max_distance,
            transformer_blocks=model.transformer_blocks,
            attention_heads=model.attention_heads,
            otd_latent_dim=model.otd_latent_dim,
            flow_width=model.flow_width, flow_depth=model.flow_depth,
            flow_steps=model.flow_steps,
            dropout_probability=model.dropout_probability,
            dropout_temperature=model.dropout_temperature,
            spatial_cutoff=model.spatial_cutoff,
            graph_neighbors=model.graph_neighbors,
            local_graph_neighbors=model.local_graph_neighbors,
            long_range_graph_neighbors=model.long_range_graph_neighbors,
            long_range_selection=model.long_range_selection,
            include_sequence_neighbours=model.include_sequence_neighbours,
            af3_direct_features=model.af3_direct_features,
            conditional_flow=model.conditional_flow,
            dense_pair_mlp=model.architecture == "direct_af3_otd",
            regional_l2=model.regional_l2,
            signed_regional=model.signed_regional,
            calibrated_otd=model.calibrated_otd,
            regional_heads=model.regional_heads,
            decoder_only_otd=model.decoder_only_otd,
            decoder_otd_masks=model.decoder_otd_masks,
            local_otd_latent_dim=model.local_otd_latent_dim,
            backbone_decoder=model.backbone_decoder,
            learned_attention_masks=model.learned_attention_masks,
            max_torsion_delta=model.max_torsion_delta,
        )
    if model.architecture == "node_edge_otd_egnn":
        return sample_proposed_backbone(
            parameters, batch, key, num_samples=count, node_dim=model.node_dim,
            edge_dim=model.edge_dim,
            sequence_separation_bins=model.sequence_separation_bins,
            radial_basis_size=model.radial_basis_size,
            radial_max_distance=model.radial_max_distance,
            otd_latent_dim=model.otd_latent_dim, edge_otd_rank=model.edge_otd_rank,
            flow_width=model.flow_width,
            flow_depth=model.flow_depth, flow_steps=model.flow_steps,
            dropout_probability=model.dropout_probability,
            dropout_temperature=model.dropout_temperature,
            spatial_cutoff=model.spatial_cutoff,
            graph_neighbors=model.graph_neighbors,
        )
    sampler = sample_backbone_residuals if model.backbone_atoms == 4 else sample_residuals
    return sampler(
        parameters, batch, key, num_samples=count, latent_dim=model.latent_dim,
        flow_width=model.flow_width, flow_depth=model.flow_depth,
        flow_steps=model.flow_steps, dropout_probability=model.dropout_probability,
        dropout_temperature=model.dropout_temperature,
        global_dropout_fraction=model.global_dropout_fraction,
        shared_mode_rank=model.shared_mode_rank,
        shared_mode_initial_scale=model.shared_mode_initial_scale,
        stochastic_pair_masks=model.stochastic_pair_masks,
        pair_mask_probability=model.pair_mask_probability,
        pair_mask_temperature=model.pair_mask_temperature,
        pair_masked_convolution=model.pair_masked_convolution,
        joint_coordinate_latent_dim=model.joint_coordinate_latent_dim,
        joint_coordinate_layers=model.joint_coordinate_layers,
        joint_coordinate_initial_scale=model.joint_coordinate_initial_scale,
        structural_flow_steps=model.structural_flow_steps,
        structural_flow_base_scale=model.structural_flow_base_scale,
        equivariant_coordinate_layers=model.equivariant_coordinate_layers,
        return_flow_loss=return_flow_loss,
    )


def objective(
    parameters,
    batch,
    key,
    count,
    model,
    coordinate_es_windows=(1, 4, 16),
    coordinate_es_marginal_weight=0.25,
    coordinate_es_intermediate_weight=0.50,
    coordinate_es_global_weight=0.25,
    mehler_coordinate_scales=(0.5, 1.0, 2.0, 4.0),
    structural_coordinate_scales=(0.5, 1.0, 2.0, 4.0),
    lambda_coordinate_score=0.35,
    lambda_full_kernel=0.35,
    lambda_local_distance=0.15,
    lambda_pair_frame=0.15,
    lambda_backbone_geometry=0.15,
    lambda_kinetic=0.0,
    return_components=False,
    compute_diagnostic_scores=True,
    lambda_peptide_geometry=0.0,
    coordinate_es_spatial_weight=0.0,
    coordinate_es_relative_weight=0.0,
    lambda_confidence=0.0,
):
    """Structural proper scores with an optional per-sample peptide penalty."""
    sampled = _sample(
        parameters, batch, key, count, model,
        return_flow_loss=model.structural_flow_steps > 0,
    )
    residuals, _, kinetic = sampled[:3]
    if count == 1:
        if model.learned_attention_masks or model.architecture != "sparse_otd_transformer":
            raise ValueError("K=1 is supported only for the deterministic sparse Transformer")
        # Two identical copies let the existing U-statistic diagnostics evaluate
        # the exact point-mass score: accuracy minus zero diversity. Sample once.
        residuals = jnp.repeat(residuals, 2, axis=1)
    if model.backbone_atoms == 4:
        backbone_residuals = residuals
        residuals = backbone_residuals[..., 1, :]
    else:
        backbone_residuals = None
    target, reference, mask = batch["residual"], batch["x_pred"], batch["mask"]
    if backbone_residuals is not None:
        scored_backbone, scored_target = gauge_fixed_backbone_residuals(
            backbone_residuals,
            batch["backbone_residual"],
            batch["backbone_pred"],
            batch["backbone_atom_mask"],
        )
        coordinate_score, coordinate_metrics = multiscale_backbone_energy_score(
            scored_backbone,
            scored_target,
            batch["backbone_atom_mask"],
            window_sizes=coordinate_es_windows,
            marginal_weight=coordinate_es_marginal_weight,
            intermediate_weight=coordinate_es_intermediate_weight,
            global_weight=coordinate_es_global_weight,
            spatial_weight=coordinate_es_spatial_weight,
            relative_weight=coordinate_es_relative_weight,
            spatial_ca=batch["backbone_pred"][:, :, 1],
            spatial_mask=batch["mask"] & batch.get(
                "backbone_pred_atom_mask", batch["mask"][..., None].repeat(4, axis=-1)
            )[..., 1],
        )
        full_kernel, full_kernel_metrics = mehler_kernel_backbone_score(
            scored_backbone,
            scored_target,
            batch["backbone_atom_mask"],
            coordinate_scales=mehler_coordinate_scales,
        )
        local_distance, pair_frame, structural_metrics = (
            structural_mehler_backbone_score(
                backbone_residuals,
                batch["backbone_residual"],
                batch["backbone_pred"],
                batch["backbone_atom_mask"],
                coordinate_scales=structural_coordinate_scales,
            )
        )
        if compute_diagnostic_scores:
            _, lddt_metrics = joint_backbone_lddt_energy_score(
                backbone_residuals,
                batch["backbone_residual"],
                batch["backbone_pred"],
                batch["backbone_atom_mask"],
            )
        else:
            lddt_metrics = {}
    else:
        raise ValueError("Coordinate ES training requires N-CA-C-O backbone residuals")
        lddt, lddt_metrics = joint_soft_lddt_energy_score(
            residuals, target, mask, reference
        )
    if backbone_residuals is not None and compute_diagnostic_scores:
        _, pae_metrics = joint_backbone_pae_energy_score(
            backbone_residuals, batch["backbone_residual"],
            batch["backbone_pred"], batch["backbone_atom_mask"],
        )
    elif compute_diagnostic_scores:
        _, pae_metrics = joint_pae_energy_score(
            residuals, target, reference, mask,
            backbone_mask=batch["backbone_mask"],
        )
    else:
        pae_metrics = {}
    if backbone_residuals is not None:
        geometry, geometry_metrics = backbone_geometry_mae(
            backbone_residuals,
            batch["backbone_residual"],
            batch["backbone_pred"],
            batch["backbone_atom_mask"],
            batch["backbone_mask"],
        )
    else:
        geometry = jnp.asarray(0.0)
        geometry_metrics = {}
    weighted_coordinate = lambda_coordinate_score * coordinate_score
    weighted_full_kernel = lambda_full_kernel * full_kernel
    weighted_local_distance = lambda_local_distance * local_distance
    weighted_pair_frame = lambda_pair_frame * pair_frame
    weighted_geometry = lambda_backbone_geometry * geometry
    weighted_kinetic = lambda_kinetic * kinetic
    weighted_peptide = lambda_peptide_geometry * geometry_metrics["peptide_cn_sample_mae"] / 10.0
    loss = (
        weighted_coordinate
        + weighted_full_kernel
        + weighted_local_distance
        + weighted_pair_frame
        + weighted_geometry
        + weighted_kinetic
        + weighted_peptide
    )
    valid_dimensions = jnp.maximum(
        3 * batch["backbone_atom_mask"].sum(axis=(1, 2)), 1
    ).astype(scored_backbone.dtype)
    centred = scored_backbone - scored_backbone.mean(axis=1, keepdims=True)
    support = batch["backbone_atom_mask"][..., None]
    squared_spread = jnp.where(
        support[:, None], centred**2, 0.0
    ).sum(axis=(2, 3, 4)) / valid_dimensions[:, None]
    rms_spread = jnp.sqrt(jnp.maximum(squared_spread.mean(axis=1), 0.0)).mean()
    intermediate_scale_weight = coordinate_es_intermediate_weight / max(
        len(coordinate_es_windows) - 1, 1
    )
    scale_weights = (
        coordinate_es_marginal_weight,
        *(intermediate_scale_weight for _ in coordinate_es_windows[1:]),
        coordinate_es_global_weight,
    )
    scale_scores = tuple(
        coordinate_metrics[f"coordinate_es_w{size}"]
        for size in coordinate_es_windows
    ) + (coordinate_metrics["coordinate_es_global"],)
    if coordinate_es_spatial_weight:
        scale_scores += (coordinate_metrics["coordinate_es_spatial"],)
        scale_weights += (coordinate_es_spatial_weight,)
    if coordinate_es_relative_weight:
        scale_scores += (coordinate_metrics["coordinate_es_relative"],)
        scale_weights += (coordinate_es_relative_weight,)
    weighted_components = (
        lambda_coordinate_score
        * jnp.asarray(scale_scores)
        * jnp.asarray(scale_weights)
    )
    weighted_components = jnp.concatenate((
        weighted_components,
        jnp.asarray((
            weighted_full_kernel,
            weighted_local_distance,
            weighted_pair_frame,
            weighted_geometry,
            weighted_kinetic,
            weighted_peptide,
        )),
    ))
    confidence_metrics = {}
    if lambda_confidence:
        from af3_otd.losses.confidence_ranking import confidence_loss
        score, confidence_metrics = confidence_loss(
            backbone_residuals, batch, jax.random.fold_in(key, 731))
        weighted = lambda_confidence * score
        confidence_metrics["base_objective"] = loss
        confidence_metrics["weighted_confidence"] = weighted
        loss = loss + weighted
        weighted_components = jnp.append(weighted_components, weighted)
    metrics = {
        **confidence_metrics,
        "total": loss,
        "weighted_coordinate_score": weighted_coordinate,
        "weighted_full_kernel": weighted_full_kernel,
        "weighted_local_distance": weighted_local_distance,
        "weighted_pair_frame": weighted_pair_frame,
        "weighted_backbone_geometry": weighted_geometry,
        "weighted_kinetic": weighted_kinetic,
        "weighted_peptide_geometry": weighted_peptide,
        "rms_spread": rms_spread,
        "scoring_objective": loss,
        "kinetic": kinetic,
        **coordinate_metrics,
        **full_kernel_metrics,
        **structural_metrics,
        **lddt_metrics,
        **pae_metrics,
        **geometry_metrics,
    }
    return (loss, (metrics, weighted_components)) if return_components else (loss, metrics)


def _initialise(model, item, key):
    if model.architecture in ("sparse_otd_transformer", "direct_af3_otd"):
        return init_sparse_transformer_params(
            key, single_dim=item["single"].shape[-1],
            pair_dim=item["pair"].shape[-1], node_dim=model.node_dim,
            edge_dim=model.edge_dim, aa_embedding_dim=model.aa_embedding_dim,
            sequence_separation_bins=model.sequence_separation_bins,
            radial_basis_size=model.radial_basis_size,
            radial_max_distance=model.radial_max_distance,
            encoder_layers=model.encoder_layers,
            af3_direct_features=model.af3_direct_features,
            transformer_blocks=model.transformer_blocks,
            attention_heads=model.attention_heads,
            otd_latent_dim=model.otd_latent_dim,
            flow_width=model.flow_width, flow_depth=model.flow_depth,
            flow_steps=model.flow_steps,
            dropout_probability=model.dropout_probability,
            dropout_temperature=model.dropout_temperature,
            backbone_atoms=model.backbone_atoms,
            conditional_flow=model.conditional_flow,
            dense_pair_mlp=model.architecture == "direct_af3_otd",
            calibrated_otd=model.calibrated_otd,
            regional_heads=model.regional_heads,
            decoder_only_otd=model.decoder_only_otd,
            decoder_otd_masks=model.decoder_otd_masks,
            local_otd_latent_dim=model.local_otd_latent_dim,
            backbone_decoder=model.backbone_decoder,
            learned_attention_masks=model.learned_attention_masks,
        )
    if model.architecture == "node_edge_otd_egnn":
        return init_proposed_params(
            key, single_dim=item["single"].shape[-1],
            pair_dim=item["pair"].shape[-1], node_dim=model.node_dim,
            edge_dim=model.edge_dim, aa_embedding_dim=model.aa_embedding_dim,
            sequence_separation_bins=model.sequence_separation_bins,
            radial_basis_size=model.radial_basis_size,
            radial_max_distance=model.radial_max_distance,
            encoder_layers=model.encoder_layers, egnn_layers=model.egnn_layers,
            otd_latent_dim=model.otd_latent_dim, edge_otd_rank=model.edge_otd_rank,
            flow_width=model.flow_width,
            flow_depth=model.flow_depth, flow_steps=model.flow_steps,
            dropout_probability=model.dropout_probability,
            dropout_temperature=model.dropout_temperature,
            backbone_atoms=model.backbone_atoms,
        )
    return init_params(
        key,
        single_dim=item["single"].shape[-1],
        pair_dim=item["pair"].shape[-1],
        **{name: value for name, value in asdict(model).items()
           if name in inspect.signature(init_params).parameters},
    )


def _mask_only_updates(tree):
    """Keep mask/flow leaves, including masks nested inside structural blocks."""
    def keep(path, value):
        names = {getattr(entry, "key", None) for entry in path}
        allowed = {"attention_otd", "local_attention_otd", "stochastic_output",
                   "mask_hidden", "mask_logits", "decoder_otd"}
        return value if names & allowed else jnp.zeros_like(value)
    return jax.tree_util.tree_map_with_path(keep, tree)


def _warm_start(parameters, checkpoint):
    """Restore every compatible top-level baseline subtree."""
    state = serialization.msgpack_restore(Path(checkpoint).read_bytes())
    state.pop("velocity_context_1", None)
    state.pop("velocity_context_2", None)
    restored = dict(parameters)
    loaded = []
    for name, value in parameters.items():
        if name not in state:
            continue
        try:
            candidate = serialization.from_state_dict(value, state[name])
            if [np.shape(x) for x in jax.tree.leaves(value)] != [
                np.shape(x) for x in jax.tree.leaves(candidate)
            ]:
                raise ValueError("checkpoint parameter shapes differ")
            restored[name] = candidate
        except (ValueError, TypeError) as error:
            raise ValueError(
                f"warm-start parameter {name!r} is incompatible with {checkpoint}"
            ) from error
        loaded.append(name)
    if "attention_otd" in parameters and "blocks" in parameters:
        # Sparse Transformer checkpoints include its structural base and the
        # inactive (therefore still initialized) mask/flow parameter subtrees.
        # A decoder OTD branch can be added to an existing deterministic
        # baseline; its zero output preserves that baseline at warm start.
        required = set(parameters) - {"decoder_otd"}
    else:
        pair_encoder = "pair_mlp" if "pair_mlp" in parameters else "pair_cnn"
        required = {
            "dropout", "mlp_encoder", "decoder_mlp", "output",
            pair_encoder, "pair_fuse",
        }
    missing = required.difference(loaded)
    if missing:
        raise ValueError(f"warm-start checkpoint is missing baseline parameters: {missing}")
    return restored, tuple(loaded)


def _split_manifest(path):
    splits = {name: [] for name in ("train", "validation", "test")}
    for row in read_manifest(path):
        splits[row["split"]].append(row)
    if any(not rows for rows in splits.values()):
        raise ValueError("manifest must contain train, validation and test proteins")
    return splits


def _load(row, pad_to):
    return load_row(row, pad_to, include_pair_features=True, cache=False)


def _padding_for(row, config):
    if not config.padding_buckets:
        return config.pad_to
    length = len(row.get("sequence", ""))
    for size in config.padding_buckets:
        if size >= length:
            return size
    raise ValueError(
        f"sequence length {length} exceeds the largest padding bucket "
        f"{config.padding_buckets[-1]}"
    )


def _evaluate(
    parameters, rows, key, count, config, progress=None, task=None,
    *, exact_pairs=False,
):
    # Loss configuration is static because window sizes and family weights
    # determine the compiled multiscale score.
    # Only parameters, batch and PRNG key are dynamic. Include new score
    # settings automatically when the objective signature grows.
    compiled = jax.jit(objective, static_argnames=tuple(inspect.signature(objective).parameters)[3:])
    results = []
    for row in rows:
        try:
            item = _load(row, _padding_for(row, config))
        except Exception as error:
            print(f"skip {row['protein_id']}: {error}", flush=True)
            if progress is not None:
                progress.advance(task)
            continue
        key, sample_key = jax.random.split(key)
        _, metrics = compiled(
            parameters,
            _batch(item),
            sample_key,
            count,
            config.model,
            config.coordinate_es_windows,
            config.coordinate_es_marginal_weight,
            config.coordinate_es_intermediate_weight,
            config.coordinate_es_global_weight,
            config.mehler_coordinate_scales,
            config.structural_coordinate_scales,
            config.lambda_coordinate_score,
            config.lambda_full_kernel,
            config.lambda_local_distance,
            config.lambda_pair_frame,
            config.lambda_backbone_geometry,
            config.lambda_kinetic,
            False,
            True,
            config.lambda_peptide_geometry, config.coordinate_es_spatial_weight, config.coordinate_es_relative_weight,
            config.lambda_confidence,
        )
        results.append(
            {
                "protein_id": row["protein_id"],
                **jax.tree.map(float, jax.device_get(metrics)),
            }
        )
        if progress is not None:
            progress.advance(task)
    return results, key


def _save_samples(parameters, rows, directory, key, count, config, chunk_size=16):
    directory.mkdir(exist_ok=True)
    for index, row in enumerate(rows):
        item = _load(row, _padding_for(row, config))
        residual_chunks, coordinate_chunks = [], []
        remaining = count
        while remaining:
            current = min(chunk_size, remaining)
            key, sample_key = jax.random.split(key)
            residuals, coordinates, _ = _sample(
                parameters, _batch(item), sample_key, current, config.model
            )
            # Move completed chunks off device immediately. This prevents the
            # final K=128 ensemble from competing with persistent JAX buffers.
            residual_chunks.append(np.asarray(residuals))
            coordinate_chunks.append(np.asarray(coordinates))
            remaining -= current
        residuals = np.concatenate(residual_chunks, axis=1)
        coordinates = np.concatenate(coordinate_chunks, axis=1)
        length = item["length"]
        backbone = config.model.backbone_atoms == 4
        ca_residuals = residuals[..., 1, :] if backbone else residuals
        ca_coordinates = coordinates[..., 1, :] if backbone else coordinates
        extra = ({
            "backbone_residual_samples": np.asarray(residuals[0, :, :length]),
            "backbone_samples": np.asarray(coordinates[0, :, :length]),
            "backbone_pred": np.asarray(item["backbone_pred"][:length]),
            "backbone_true": np.asarray(item["backbone_true"][:length]),
            "backbone_atom_mask": np.asarray(item["backbone_atom_mask"][:length]),
        } if backbone else {})
        np.savez_compressed(
            directory / f"{index:02d}_{row['protein_id']}.npz",
            residual_samples=np.asarray(ca_residuals[0, :, :length]),
            coordinate_samples=np.asarray(ca_coordinates[0, :, :length]),
            target_residual=np.asarray(item["residual"][:length]),
            x_pred=np.asarray(item["x_pred"][:length]),
            x_true=np.asarray(item["x_true"][:length]),
            **extra,
        )
    return key


def generate_test_samples(run_dir, count=128, checkpoint="last", *, split="test"):
    """Generate ensembles for an explicit split from a saved checkpoint."""
    run_dir = Path(run_dir)
    if split not in ("validation", "test"):
        raise ValueError("split must be validation or test")
    saved = json.loads((run_dir / "training_config.json").read_text())
    saved_model = saved.get("model", saved)
    model = ModelConfig(
        **{
            name: saved_model.get(name, 1 if name == "backbone_atoms" else default)
            for name, default in asdict(ModelConfig()).items()
        }
    )
    config = RunConfig(
        manifest=run_dir / "manifest.csv",
        output_dir=run_dir,
        model=model,
        evaluation_samples=count,
        pad_to=saved.get("pad_to", 384),
        seed=saved.get("seed", 0),
    )
    splits = _split_manifest(config.manifest)
    example = _load(splits["train"][0], _padding_for(splits["train"][0], config))
    key, init_key = jax.random.split(jax.random.PRNGKey(config.seed))
    parameters = _initialise(model, example, init_key)
    state = serialization.msgpack_restore(
        (run_dir / f"{checkpoint}_params.msgpack").read_bytes()
    )
    state.pop("velocity_context_1", None)
    state.pop("velocity_context_2", None)
    parameters = serialization.from_state_dict(parameters, state)
    subdir = {
        "best": "samples",
        "best_pae_macro": "samples_pae_macro",
        "last": "samples_last",
        "best_validation": "samples_best_validation",
    }[checkpoint]
    if split != "test":
        subdir = f"{split}_{subdir}"
    _save_samples(parameters, splits[split], run_dir / subdir, key, count, config)


def _write_csv(path, rows):
    # Resumed runs may acquire new diagnostics after a code update. Preserve
    # the historical column order, append newly introduced fields, and leave
    # their cells empty in older rows.
    fieldnames = list(dict.fromkeys(
        name for row in rows for name in row
    ))
    with path.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, restval="")
        writer.writeheader()
        writer.writerows(rows)


def _atomic_write(path, data):
    """Replace a checkpoint only after its complete contents reach disk."""
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def _save_training_state(
    path, parameters, optimiser_state, key, epoch, next_position, training
):
    state = {
        "parameters": jax.tree.map(np.asarray, parameters),
        "optimiser_state": jax.tree.map(np.asarray, optimiser_state),
        "key": np.asarray(key),
        "epoch": epoch,
        "next_position": next_position,
        "training": training,
    }
    _atomic_write(path, serialization.to_bytes(state))


def _restore_training_state(path, parameters, optimiser_state):
    state = serialization.msgpack_restore(path.read_bytes())
    parameters = serialization.from_state_dict(parameters, state["parameters"])
    optimiser_state = serialization.from_state_dict(
        optimiser_state, state["optimiser_state"]
    )
    saved_training = state["training"]
    if isinstance(saved_training, dict):
        saved_training = [
            saved_training[name]
            for name in sorted(saved_training, key=lambda value: int(value))
        ]
    return (
        parameters,
        optimiser_state,
        jnp.asarray(state["key"]),
        int(state["epoch"]),
        int(state["next_position"]),
        list(saved_training),
    )


def _save_best_validation(directory, parameters, history, record):
    """Keep the best validation checkpoint, including across resumed epochs."""
    value = float(record["validation_scoring_objective"])
    previous = min((float(row["validation_scoring_objective"]) for row in history),
                   default=float("inf"))
    if np.isfinite(value) and value < previous:
        _atomic_write(directory / "best_validation_params.msgpack",
                      serialization.to_bytes(jax.tree.map(np.asarray, parameters)))
        _atomic_write(directory / "best_validation.json", json.dumps({
            "epoch": int(record["epoch"]), "validation_scoring_objective": value,
        }, indent=2).encode() + b"\n")


def _learning_rate_schedule(config, steps):
    factors = config.learning_rate_decay_factors or (
        (config.learning_rate_decay,) * len(config.learning_rate_decay_epochs)
    )
    if len(factors) != len(config.learning_rate_decay_epochs):
        raise ValueError("one learning rate factor is required per decay epoch")
    if any(not np.isfinite(value) or value <= 0 for value in factors):
        raise ValueError("learning rate factors must be finite and positive")
    return optax.piecewise_constant_schedule(config.learning_rate, {
        epoch * steps: factor
        for epoch, factor in zip(config.learning_rate_decay_epochs, factors)
    })


def train(config=RUN):
    """Run the single declared experiment."""
    console = Console()
    if config.model.structural_flow_steps:
        raise ValueError("structural flow is not part of the supported objective")
    resume_path = config.output_dir / "training_state.msgpack"
    legacy_path = config.output_dir / "last_params.msgpack"
    legacy_resume = (
        legacy_path
        if legacy_path.is_file() and not resume_path.exists()
        else None
    )
    if config.output_dir.exists() and legacy_resume is None and not resume_path.exists():
        # A failed initialisation may already have written these immutable
        # bootstrap files without ever producing a checkpoint.  Restarting
        # from scratch in that directory is safe; any other artefact means the
        # directory represents a run whose state we must not guess.
        bootstrap_files = {"manifest.csv", "training_config.json", "training_probe_manifest.csv"}
        unexpected = {
            path.name for path in config.output_dir.iterdir()
            if path.name not in bootstrap_files
        }
        if unexpected:
            raise FileExistsError(
                f"{config.output_dir} has no resumable checkpoint and contains "
                f"unexpected artefacts: {sorted(unexpected)}"
            )
    if config.checkpoint_every < 1:
        raise ValueError("checkpoint_every must be at least 1")
    if config.padding_buckets:
        buckets = config.padding_buckets
        if any(not isinstance(size, int) or size < 1 for size in buckets):
            raise ValueError("padding_buckets must contain positive integers")
        if any(left >= right for left, right in zip(buckets, buckets[1:])):
            raise ValueError("padding_buckets must be strictly increasing")
        if buckets[-1] != config.pad_to:
            raise ValueError("the largest padding bucket must equal pad_to")
    console.print("[bold]OTD training[/bold] · preparing run")
    config.output_dir.mkdir(parents=True, exist_ok=True)
    if not (config.output_dir / "manifest.csv").exists():
        shutil.copyfile(config.manifest, config.output_dir / "manifest.csv")
    recorded = asdict(config)
    recorded.update(recorded.pop("model"))
    recorded.update(
        loss="hybrid_structural_distribution_score",
        coordinate_es_windows=config.coordinate_es_windows,
        coordinate_es_family_weights={
            "marginal": config.coordinate_es_marginal_weight,
            "intermediate": config.coordinate_es_intermediate_weight,
            "global": config.coordinate_es_global_weight,
            "spatial": config.coordinate_es_spatial_weight,
            "relative": config.coordinate_es_relative_weight,
        },
        coordinate_gauge="masked_kabsch_to_af3_backbone",
        coordinate_score_components=[
            "coordinate_es_w1", "coordinate_es_w4", "coordinate_es_w16",
            "coordinate_es_global",
        ] + (["coordinate_es_spatial"] if config.coordinate_es_spatial_weight else [])
        + (["coordinate_es_relative"] if config.coordinate_es_relative_weight else []),
        graph_neighbour_policy="All valid AF3 pairs" if config.model.architecture == "direct_af3_otd" else (
            (
                f"AF3-coordinate multiscale sparse graph: "
                f"{config.model.local_graph_neighbors} within "
                f"{config.model.spatial_cutoff:g}A and "
                f"{config.model.long_range_graph_neighbors} long-range via "
                f"{config.model.long_range_selection}"
            ) if config.model.architecture == "sparse_otd_transformer"
            and config.model.long_range_graph_neighbors else (
                f"AF3-coordinate local sparse graph: at most "
                f"{config.model.graph_neighbors} within "
                f"{config.model.spatial_cutoff:g}A"
            ) if config.model.architecture == "sparse_otd_transformer" else (
                "AF3-coordinate distance shells: 16 within 15A, 8 in "
                "15-30A, 4 in 30-60A, 4 beyond 60A"
            )
        ),
        graph_sequence_neighbours=config.model.include_sequence_neighbours,
        graph_radial_basis=(
            f"{config.model.radial_basis_size} Gaussian channels through "
            f"{config.model.radial_max_distance:g}A"
        ),
        coordinate_es_estimator="unbiased ensemble Energy Score",
        coordinate_es_normalization="Euclidean distance divided by sqrt(valid coordinates)",
        coordinate_es_intermediate_aggregation="equal mean over windows 4 and 16",
        hybrid_score_weights={
            "coordinate_energy": config.lambda_coordinate_score,
            "full_field_mehler": config.lambda_full_kernel,
            "local_distance_mehler": config.lambda_local_distance,
            "pair_frame_mehler": config.lambda_pair_frame,
            "backbone_geometry": config.lambda_backbone_geometry,
            "peptide_geometry": config.lambda_peptide_geometry,
            "confidence": config.lambda_confidence,
        },
        mehler_coordinate_scales=config.mehler_coordinate_scales,
        structural_coordinate_scales=config.structural_coordinate_scales,
        pair_frame_convention="AF3 Algorithm 29 N-CA-C bisector frame",
        lambda_backbone_geometry=config.lambda_backbone_geometry,
        plddt_proxy_temperature=0.05,
    )
    config_path = config.output_dir / "training_config.json"
    if not config_path.exists():
        config_path.write_text(json.dumps(recorded, indent=2, default=str) + "\n")
    splits = _split_manifest(config.manifest)
    if config.excluded_training_ids:
        excluded = set(config.excluded_training_ids)
        present = {row["protein_id"] for row in splits["train"]} & excluded
        missing_exclusions = excluded - present
        if missing_exclusions:
            raise ValueError(
                f"excluded training proteins are absent: {sorted(missing_exclusions)}"
            )
        splits["train"] = [
            row for row in splits["train"] if row["protein_id"] not in excluded
        ]
        console.print(f"excluded training proteins: {sorted(excluded)}")
    if not 0 <= config.training_probe_size <= len(splits["train"]):
        raise ValueError("training_probe_size must be between zero and the training set size")
    probe_indices = np.random.default_rng(config.validation_seed).permutation(
        len(splits["train"])
    )[:config.training_probe_size]
    training_probe = [splits["train"][index] for index in probe_indices]
    if training_probe:
        _write_csv(config.output_dir / "training_probe_manifest.csv", training_probe)
    console.print("loading first training protein and initialising parameters…")
    key, init_key = jax.random.split(jax.random.PRNGKey(config.seed))
    parameters = _initialise(
        config.model,
        _load(splits["train"][0], _padding_for(splits["train"][0], config)),
        init_key,
    )
    warm_started = ()
    if config.initial_checkpoint is not None:
        parameters, warm_started = _warm_start(
            parameters, config.initial_checkpoint
        )
    steps = len(splits["train"])
    rate = _learning_rate_schedule(config, steps)
    if config.gradient_clip_norm <= 0:
        raise ValueError("gradient_clip_norm must be positive")
    optimiser = optax.chain(
        optax.clip_by_global_norm(config.gradient_clip_norm),
        optax.adamw(rate, weight_decay=1e-5),
    )
    console.print("initialising optimiser state…")
    optimiser_state = optimiser.init(parameters)
    history = []
    start_epoch, start_position, resumed_training = 1, 0, []
    if resume_path.exists():
        (
            parameters,
            optimiser_state,
            key,
            start_epoch,
            start_position,
            resumed_training,
        ) = _restore_training_state(resume_path, parameters, optimiser_state)
        if (config.output_dir / "train_log.csv").exists():
            history = read_manifest(config.output_dir / "train_log.csv")
        console.print(
            f"resuming epoch {start_epoch} at protein {start_position + 1}/{steps}"
        )
    elif legacy_resume is not None:
        state = serialization.msgpack_restore(legacy_resume.read_bytes())
        parameters = serialization.from_state_dict(parameters, state)
        if (config.output_dir / "train_log.csv").exists():
            history = read_manifest(config.output_dir / "train_log.csv")
        start_epoch = len(history) + 1
        console.print(
            f"resuming from completed epoch {start_epoch - 1}; "
            "the legacy checkpoint did not contain optimiser state"
        )

    @jax.jit
    def step(parameters, optimiser_state, batch, key):
        augmentation_key, sample_key = jax.random.split(key)
        batch = _augment_boundaries(
            batch,
            augmentation_key,
            config.boundary_augmentation_probability,
            config.boundary_augmentation_max_trim,
        )
        def scalar_objective(values):
            loss, metrics = objective(
                values, batch, sample_key, config.training_samples, config.model,
                config.coordinate_es_windows,
                config.coordinate_es_marginal_weight,
                config.coordinate_es_intermediate_weight,
                config.coordinate_es_global_weight,
                config.mehler_coordinate_scales,
                config.structural_coordinate_scales,
                config.lambda_coordinate_score,
                config.lambda_full_kernel,
                config.lambda_local_distance,
                config.lambda_pair_frame,
                config.lambda_backbone_geometry,
                config.lambda_kinetic, False, False,
                config.lambda_peptide_geometry, config.coordinate_es_spatial_weight, config.coordinate_es_relative_weight,
                config.lambda_confidence,
            )
            return loss, metrics

        (loss, metrics), gradient = jax.value_and_grad(
            scalar_objective, has_aux=True
        )(parameters)
        gradient_norm = jnp.sqrt(sum(
            jnp.sum(leaf**2) for leaf in jax.tree.leaves(gradient)
        ))
        metrics = dict(metrics)
        metrics["gradient_norm_total"] = gradient_norm
        metrics["gradient_clip_factor"] = jnp.minimum(
            1.0, config.gradient_clip_norm / jnp.maximum(gradient_norm, 1e-12)
        )
        metrics["gradient_was_clipped"] = (
            gradient_norm > config.gradient_clip_norm
        ).astype(jnp.float32)
        if config.freeze_warm_started_base:
            gradient = {
                name: (
                    jax.tree.map(jnp.zeros_like, value)
                    if name in warm_started else value
                )
                for name, value in gradient.items()
            }
        if config.train_masks_only:
            gradient = _mask_only_updates(gradient)
        updates, optimiser_state = optimiser.update(
            gradient, optimiser_state, parameters
        )
        if config.freeze_warm_started_base:
            updates = {
                name: (
                    jax.tree.map(jnp.zeros_like, value)
                    if name in warm_started else value
                )
                for name, value in updates.items()
            }
        if config.train_masks_only:
            updates = _mask_only_updates(updates)
        return optax.apply_updates(parameters, updates), optimiser_state, loss, metrics

    console.print("starting epochs…")
    count = sum(value.size for value in jax.tree.leaves(parameters))
    recorded["parameter_count"] = int(count)
    config_path.write_text(json.dumps(recorded, indent=2, default=str) + "\n")
    console.print(
        " · ".join(
            (
                f"parameters={count:,}",
                f"hidden={config.model.node_dim if config.model.architecture in ('sparse_otd_transformer', 'direct_af3_otd', 'node_edge_otd_egnn') else config.model.hidden_dim}",
                f"latent={config.model.otd_latent_dim if config.model.architecture == 'node_edge_otd_egnn' else config.model.latent_dim}",
                f"K={config.training_samples}",
                f"validation K={config.validation_samples}",
                f"learning rate={float(rate((start_epoch - 1) * steps + start_position)):g}",
            )
        )
    )
    if warm_started:
        console.print(
            f"warm start={config.initial_checkpoint} · "
            f"frozen baseline={config.freeze_warm_started_base}"
        )
    progress = Progress(
        TextColumn("{task.description}"),
        BarColumn(),
        MofNCompleteColumn(),
        TimeElapsedColumn(),
        TimeRemainingColumn(),
        TextColumn("{task.fields[metrics]}"),
        console=console,
        disable=not console.is_terminal,
    )
    with progress:
        total = progress.add_task(
            "epochs", total=config.epochs, completed=start_epoch - 1, metrics=""
        )
        for epoch in range(start_epoch, config.epochs + 1):
            loading = progress.add_task(
                "proteins",
                total=len(splits["train"]) + len(splits["validation"]) + len(training_probe),
                metrics="",
            )
            training = resumed_training if epoch == start_epoch else []
            position = start_position if epoch == start_epoch else 0
            order = np.random.default_rng(config.seed + epoch).permutation(
                len(splits["train"])
            )
            ordered_rows = []
            for order_position, index in enumerate(order[position:], start=position):
                row = dict(splits["train"][index])
                row["_training_position"] = order_position
                ordered_rows.append(row)
            loader = RichProteinLoader(
                ordered_rows,
                config.padding_buckets or config.pad_to,
                progress,
                loading,
                max_workers=config.loader_workers,
                prefetch=config.loader_prefetch,
                cache=False,
            )
            for row, item in loader:
                key, step_key = jax.random.split(key)
                candidate_parameters, candidate_optimiser_state, loss, metrics = step(
                    parameters, optimiser_state, _batch(item), step_key
                )
                host_metrics = jax.tree.map(float, jax.device_get(metrics))
                gradient_norm = host_metrics["gradient_norm_total"]
                if not np.isfinite(float(loss)) or not np.isfinite(gradient_norm):
                    # Preserve the last finite state and retry this exact
                    # training position on resume. Never write the candidate
                    # parameters produced by a non-finite update.
                    failed_position = int(row["_training_position"])
                    _save_training_state(
                        resume_path,
                        parameters,
                        optimiser_state,
                        key,
                        epoch,
                        failed_position,
                        training,
                    )
                    raise FloatingPointError(
                        f"non-finite training step for protein "
                        f"{row['protein_id']} at epoch {epoch}, position "
                        f"{failed_position + 1}: loss={float(loss)}, "
                        f"gradient_norm={gradient_norm}"
                    )
                parameters = candidate_parameters
                optimiser_state = candidate_optimiser_state
                training.append(host_metrics)
                next_position = int(row["_training_position"]) + 1
                if next_position % config.checkpoint_every == 0:
                    _save_training_state(
                        resume_path,
                        parameters,
                        optimiser_state,
                        key,
                        epoch,
                        next_position,
                        training,
                    )
            validation, _ = _evaluate(
                parameters,
                splits["validation"],
                jax.random.fold_in(jax.random.PRNGKey(config.validation_seed), 173),
                config.validation_samples,
                config,
                progress,
                loading,
            )
            probe_metrics = []
            if training_probe:
                probe_metrics, _ = _evaluate(
                    parameters, training_probe,
                    jax.random.fold_in(jax.random.PRNGKey(config.validation_seed), 173),
                    config.validation_samples, config, progress, loading,
                )
                if len(probe_metrics) != len(training_probe):
                    raise RuntimeError("training probe evaluation skipped proteins")
                _write_csv(config.output_dir / "training_probe_metrics_last.csv", probe_metrics)
            if training_probe and len(validation) != len(splits["validation"]):
                raise RuntimeError("validation evaluation skipped proteins")
            mean = lambda rows, name: float(np.mean([row[name] for row in rows]))
            # Partial epochs resumed after a code update can contain older
            # rows with extra diagnostics. Aggregate only fields available in
            # every row, while retaining validation-only diagnostics.
            training_names = set.intersection(*(set(row) for row in training))
            validation_names = set.intersection(*(set(row) for row in validation))
            names = training_names & validation_names - {"protein_id"}
            validation_only_names = validation_names - training_names - {"protein_id"}
            record = {
                "epoch": epoch,
                "learning_rate": float(rate((epoch - 1) * steps)),
            }  # type : ignore
            record.update({name: mean(training, name) for name in sorted(names)})
            gradient_names = sorted(
                name for name in training_names if name.startswith("gradient_norm_")
            )
            record.update({name: mean(training, name) for name in gradient_names})
            record.update(
                {f"validation_{name}": mean(validation, name) for name in sorted(names)}
            )
            record.update({
                f"validation_{name}": mean(validation, name)
                for name in sorted(validation_only_names)
            })
            if "pair_correlation_scale" in parameters:
                record["pair_correlation_scale"] = float(jax.device_get(
                    jnp.tanh(parameters["pair_correlation_scale"])
                ))
                record["pair_correlation_value_scale"] = float(jax.device_get(
                    jnp.tanh(parameters["pair_correlation_value_scale"])
                ))
            if probe_metrics:
                record.update({
                    f"training_probe_{name}": mean(probe_metrics, name)
                    for name in sorted(set(probe_metrics[0]) - {"protein_id"})
                })
            _save_best_validation(config.output_dir, parameters, history, record)
            history.append(record)
            # Persist every completed epoch. Native accelerator or loader
            # failures must not discard otherwise valid training progress.
            _write_csv(config.output_dir / "train_log.csv", history)
            _atomic_write(
                config.output_dir / "last_params.msgpack",
                serialization.to_bytes(jax.tree.map(np.asarray, parameters)),
            )
            value = record["validation_scoring_objective"]
            console.print(
                f"epoch {epoch}/{config.epochs} · lr {record['learning_rate']:.2g} · "
                f"train {record['scoring_objective']:.5f} · validation {value:.5f}"
                + (f" · training probe {record['training_probe_scoring_objective']:.5f}"
                   if probe_metrics else "")
                + f" · validation C-N {record['validation_peptide_cn_mae']:.4f} A"
            )
            gap = value - record["scoring_objective"]
            progress.update(
                total,
                advance=1,
                metrics=(
                    f"train objective {record['scoring_objective']:.4f} · "
                    f"validation {value:.4f} · gap {gap:+.4f}"
                ),
            )
            progress.remove_task(loading)
            _save_training_state(
                resume_path,
                parameters,
                optimiser_state,
                key,
                epoch + 1,
                0,
                [],
            )
            start_position, resumed_training = 0, []

    if config.evaluate_test:
        last_metrics, key = _evaluate(
            parameters, splits["test"], key, config.evaluation_samples, config,
            exact_pairs=True,
        )
        _write_csv(config.output_dir / "test_metrics_last.csv", last_metrics)
        _save_samples(
            parameters,
            splits["test"],
            config.output_dir / "samples_last",
            key,
            config.evaluation_samples,
            config,
        )
        from af3_otd.geometry.evaluation import evaluate_run

        evaluate_run(
            config.output_dir,
            max_samples=config.evaluation_samples,
            backend="auto",
            save=True,
            sample_subdir="samples_last",
            output_suffix="last",
        )
    if not config.retain_training_state:
        resume_path.unlink(missing_ok=True)


def main():
    train()
