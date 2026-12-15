"""Geometry-aware node/edge OTD followed by a deterministic EGNN.

The stochastic law and geometric propagation are deliberately separated:
OTD produces relaxed node and edge gates once, at the decoder entrance, and
the shared EGNN maps each gated realization to an SE(3)-equivariant structure.
"""

from __future__ import annotations

import jax
import jax.numpy as jnp
from flax import nnx

from af3_otd.geometry.frames import backbone_frames
from .core import (
    _apply_linear, _linear, _new_dropout, _normalise, _restore_dropout,
    _rotation_matrix, _transport_masks,
)


def _residual_mlp(key, width):
    first, second = jax.random.split(key)
    return {"first": _linear(first, width, width), "second": _linear(second, width, width)}


def _apply_residual_mlp(parameters, values):
    update = jax.nn.gelu(_apply_linear(parameters["first"], _normalise(values)))
    return values + _apply_linear(parameters["second"], update)


def init_proposed_params(
    key, *, single_dim, pair_dim, node_dim=128, edge_dim=64,
    aa_embedding_dim=32, sequence_separation_bins=65, radial_basis_size=16,
    radial_max_distance=20.0, encoder_layers=2, egnn_layers=4,
    otd_latent_dim=16, edge_otd_rank=8, flow_width=128, flow_depth=2, flow_steps=8,
    dropout_probability=0.5, dropout_temperature=1.0, backbone_atoms=4,
):
    if backbone_atoms != 4:
        raise ValueError("the proposed architecture requires an N-CA-C-O backbone")
    if sequence_separation_bins < 3 or sequence_separation_bins % 2 == 0:
        raise ValueError("sequence_separation_bins must be odd and at least 3")
    keys = jax.random.split(key, 13 + encoder_layers + 7 * egnn_layers)
    cursor = 0
    single_in = _linear(keys[cursor], single_dim, node_dim); cursor += 1
    aa_embedding = 0.02 * jax.random.normal(keys[cursor], (21, aa_embedding_dim)); cursor += 1
    node_fuse = _linear(keys[cursor], node_dim + aa_embedding_dim, node_dim); cursor += 1
    pair_in = _linear(
        keys[cursor], pair_dim + sequence_separation_bins + radial_basis_size, edge_dim
    ); cursor += 1
    sequence_embedding = 0.02 * jax.random.normal(
        keys[cursor], (sequence_separation_bins, sequence_separation_bins)
    ); cursor += 1
    node_dropout = _new_dropout(
        keys[cursor], hidden_dim=node_dim, latent_dim=otd_latent_dim,
        flow_width=flow_width, flow_depth=flow_depth, flow_steps=flow_steps,
        decoder_layers=1, probability=dropout_probability,
        temperature=dropout_temperature,
    ); cursor += 1
    # A low-rank endpoint field generates a distinct gate for every directed
    # edge and channel without running the flow on K*L^2 independent states.
    edge_dropout = _new_dropout(
        keys[cursor], hidden_dim=edge_otd_rank, latent_dim=otd_latent_dim,
        flow_width=flow_width, flow_depth=flow_depth, flow_steps=flow_steps,
        decoder_layers=1, probability=dropout_probability,
        temperature=dropout_temperature,
    ); cursor += 1
    edge_mask_lift = _linear(keys[cursor], 4 * edge_otd_rank, edge_dim); cursor += 1
    output = _linear(keys[cursor], node_dim, 6); cursor += 1
    output["weight"] *= 1e-3
    parameters = {
        "single_in": single_in, "aa_embedding": aa_embedding,
        "node_fuse": node_fuse, "pair_in": pair_in,
        "sequence_embedding": sequence_embedding,
        "node_encoder": [], "node_dropout": nnx.to_pure_dict(nnx.state(node_dropout)),
        "edge_dropout": nnx.to_pure_dict(nnx.state(edge_dropout)),
        "edge_mask_lift": edge_mask_lift, "output": output, "egnn": [],
    }
    for _ in range(encoder_layers):
        parameters["node_encoder"].append(_residual_mlp(keys[cursor], node_dim)); cursor += 1
    for _ in range(egnn_layers):
        block_keys = keys[cursor:cursor + 7]; cursor += 7
        message = _linear(block_keys[0], 2 * node_dim + edge_dim + radial_basis_size, edge_dim)
        coordinate = _linear(block_keys[1], edge_dim, 1)
        coordinate["weight"] *= 1e-3
        parameters["egnn"].append({
            "message": message,
            "message_gate": _linear(block_keys[2], edge_dim, 1),
            "node": _linear(block_keys[3], edge_dim, node_dim),
            "node_gate": _linear(block_keys[4], node_dim, node_dim),
            "coordinate": coordinate,
            "edge": _linear(block_keys[5], edge_dim, edge_dim),
            "edge_gate": _linear(block_keys[6], edge_dim, edge_dim),
        })
    return parameters


def _rbf(distances, size, maximum):
    centres = jnp.linspace(0.0, maximum, size, dtype=distances.dtype)
    width = maximum / max(size - 1, 1)
    return jnp.exp(-0.5 * ((distances[..., None] - centres) / width) ** 2)


def _multiscale_spatial_neighbours(distances, pair_valid, count, local_cutoff):
    """Select fixed-budget neighbours in AF3 spatial distance shells.

    Half of the slots retain local contacts. The remainder explicitly covers
    progressively wider AF3 distance shells, preventing compact domains from
    consuming the complete sparse-graph budget. No sequence-distance or
    native-structure information enters the selection.
    """
    length = distances.shape[-1]
    count = min(count, max(length - 1, 1))
    quotas = (count // 2, count // 4, count // 8)
    quotas = quotas + (count - sum(quotas),)
    boundaries = (
        (0.0, local_cutoff),
        (local_cutoff, 2.0 * local_cutoff),
        (2.0 * local_cutoff, 4.0 * local_cutoff),
        (4.0 * local_cutoff, jnp.inf),
    )
    identity = jnp.eye(length, dtype=bool)[None]
    indices, validities = [], []
    for quota, (lower, upper) in zip(quotas, boundaries):
        in_shell = (
            pair_valid & ~identity & (distances > lower) & (distances <= upper)
        )
        ranking = jnp.where(in_shell, distances, jnp.inf)
        selected = jnp.argsort(ranking, axis=-1)[..., :quota]
        selected_distance = jnp.take_along_axis(distances, selected, axis=2)
        selected_valid = jnp.take_along_axis(in_shell, selected, axis=2)
        selected_valid &= jnp.isfinite(selected_distance)
        indices.append(selected)
        validities.append(selected_valid)
    return jnp.concatenate(indices, axis=-1), jnp.concatenate(validities, axis=-1)


def _encode(parameters, batch, *, sequence_separation_bins, radial_basis_size,
            radial_max_distance):
    mask = batch["mask"]
    pair_valid = mask[:, :, None] & mask[:, None, :]
    single = jax.nn.gelu(_apply_linear(parameters["single_in"], _normalise(batch["single"])))
    tokens = jnp.clip(batch["tokens"], 0, 20)
    aa = parameters["aa_embedding"][tokens]
    nodes = jax.nn.gelu(_apply_linear(parameters["node_fuse"], jnp.concatenate((single, aa), -1)))
    for layer in parameters["node_encoder"]:
        nodes = _apply_residual_mlp(layer, nodes)
    nodes = jnp.where(mask[..., None], nodes, 0)
    length = mask.shape[1]
    half = sequence_separation_bins // 2
    indices = jnp.arange(length)
    separation = jnp.clip(indices[None, :] - indices[:, None], -half, half) + half
    separation_features = parameters["sequence_embedding"][separation]
    separation_features = jnp.broadcast_to(
        separation_features[None], (mask.shape[0], length, length, sequence_separation_bins)
    )
    ca = batch["backbone_pred"][..., 1, :]
    distance = jnp.sqrt(jnp.sum((ca[:, :, None] - ca[:, None, :]) ** 2, -1) + 1e-8)
    radial = _rbf(distance, radial_basis_size, radial_max_distance)
    pair_input = jnp.concatenate((_normalise(batch["pair"]), separation_features, radial), -1)
    edges = jax.nn.gelu(_apply_linear(parameters["pair_in"], pair_input))
    return nodes, jnp.where(pair_valid[..., None], edges, 0), pair_valid, radial


def sample_proposed_backbone(
    parameters, batch, key, *, num_samples=4, node_dim=128, edge_dim=64,
    sequence_separation_bins=65, radial_basis_size=16,
    radial_max_distance=20.0, otd_latent_dim=16, flow_width=128,
    edge_otd_rank=8, flow_depth=2, flow_steps=8, dropout_probability=0.5,
    dropout_temperature=1.0, spatial_cutoff=15.0, graph_neighbors=32, **_,
):
    nodes, edges, pair_valid, initial_radial = _encode(
        parameters, batch, sequence_separation_bins=sequence_separation_bins,
        radial_basis_size=radial_basis_size, radial_max_distance=radial_max_distance,
    )
    mask = batch["mask"]
    node_flow = _restore_dropout(
        {"dropout": parameters["node_dropout"]}, hidden_dim=node_dim,
        latent_dim=otd_latent_dim, flow_width=flow_width, flow_depth=flow_depth,
        flow_steps=flow_steps, decoder_layers=1, probability=dropout_probability,
        temperature=dropout_temperature,
    )
    edge_flow = _restore_dropout(
        {"dropout": parameters["edge_dropout"]}, hidden_dim=edge_otd_rank,
        latent_dim=otd_latent_dim, flow_width=flow_width, flow_depth=flow_depth,
        flow_steps=flow_steps, decoder_layers=1, probability=dropout_probability,
        temperature=dropout_temperature,
    )
    node_key, edge_key = jax.random.split(key)
    node_masks, node_action = _transport_masks(node_flow, node_key, mask, num_samples, flow_steps)
    edge_codes, edge_action = _transport_masks(
        edge_flow, edge_key, mask, num_samples, flow_steps
    )
    reference = batch["backbone_pred"]
    atom_mask = batch["backbone_atom_mask"]
    frames, frame_valid = backbone_frames(reference, atom_mask, 1e-8, jnp)
    identity = jnp.broadcast_to(jnp.eye(3, dtype=reference.dtype), frames.shape)
    frames = jnp.where(frame_valid[..., None, None], frames, identity)
    initial_distance = jnp.sqrt(jnp.sum(
        (reference[:, :, None, 1] - reference[:, None, :, 1]) ** 2, -1
    ) + 1e-8)
    # Materialise only N directed edges per residue, stratified exclusively by
    # AF3 spatial distance so local contacts cannot hide inter-domain context.
    # This changes the sampled EGNN tensors from K*L*L*C to K*L*N*C.
    length = mask.shape[1]
    neighbour_index, neighbour_valid = _multiscale_spatial_neighbours(
        initial_distance, pair_valid, graph_neighbors, spatial_cutoff
    )
    neighbours = neighbour_index.shape[-1]
    neighbour_distance = jnp.take_along_axis(
        initial_distance, neighbour_index, axis=2
    )
    sparse_edges = jnp.take_along_axis(
        edges, neighbour_index[..., None], axis=2
    )

    def gather_nodes(values):
        # Direct batched indexing is important here. Broadcasting values to
        # [B,L,L,...] before take_along_axis can be materialised by XLA under
        # the outer sample vmap, defeating the sparse graph representation.
        return jax.vmap(lambda protein, indices: protein[indices])(
            values, neighbour_index
        )

    def decode(node_mask, edge_code):
        h = nodes * node_mask
        source = jnp.broadcast_to(
            edge_code[:, :, None],
            edge_code.shape[:2] + (neighbours, edge_code.shape[-1]),
        )
        target = gather_nodes(edge_code)
        edge_code_pair = jnp.concatenate(
            (source, target, source - target, source * target), axis=-1
        )
        channel_mask = jax.nn.sigmoid(
            _apply_linear(parameters["edge_mask_lift"], edge_code_pair)
        )
        e = sparse_edges * channel_mask
        x = reference[..., 1, :]
        degree = jnp.maximum(neighbour_valid.sum(-1, keepdims=True), 1)
        for block in parameters["egnn"]:
            neighbour_x = gather_nodes(x)
            displacement = x[:, :, None] - neighbour_x
            distance = jnp.sqrt(jnp.sum(displacement ** 2, -1) + 1e-8)
            radial = _rbf(distance, radial_basis_size, radial_max_distance)
            message_input = jnp.concatenate((
                jnp.broadcast_to(
                    h[:, :, None], h.shape[:2] + (neighbours, h.shape[-1])
                ),
                gather_nodes(h),
                e, radial,
            ), -1)
            message = jax.nn.gelu(_apply_linear(block["message"], message_input))
            message *= jax.nn.sigmoid(_apply_linear(block["message_gate"], message))
            message = jnp.where(neighbour_valid[..., None], message, 0)
            coefficient = _apply_linear(block["coordinate"], message)[..., 0]
            x = x + jnp.sum(coefficient[..., None] * displacement, axis=2) / degree
            aggregated = message.sum(axis=2) / degree
            update = jax.nn.gelu(_apply_linear(block["node"], aggregated))
            h = h + jax.nn.sigmoid(_apply_linear(block["node_gate"], h)) * update
            h = jnp.where(mask[..., None], h, 0)
            edge_update = jax.nn.gelu(_apply_linear(block["edge"], message))
            e = e + jax.nn.sigmoid(_apply_linear(block["edge_gate"], e)) * edge_update
            e = jnp.where(neighbour_valid[..., None], e, 0)
        components = _apply_linear(parameters["output"], h)
        translation = jnp.einsum("blij,blj->bli", frames, components[..., :3])
        local_rotation = _rotation_matrix(components[..., 3:])
        rotation = frames @ local_rotation @ jnp.swapaxes(frames, -1, -2)
        offsets = reference - reference[..., 1:2, :]
        rotated = jnp.einsum("blij,blaj->blai", rotation, offsets)
        coordinates = x[..., None, :] + translation[..., None, :] + rotated
        valid_atoms = atom_mask & mask[..., None]
        return jnp.where(valid_atoms[..., None], coordinates, reference)

    coordinates = jax.vmap(decode, in_axes=(1, 1), out_axes=1)(node_masks, edge_codes)
    residuals = coordinates - reference[:, None]
    return residuals, coordinates, node_action + edge_action
