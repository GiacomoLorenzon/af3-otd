"""Sparse geometric Transformer with a protein-shared OTD attention law."""

from __future__ import annotations

import jax
import jax.numpy as jnp
from flax import nnx

from af3_otd.geometry.frames import backbone_frames
from .kinematic import decode_torsion_backbone
from .core import (
    _apply_linear, _linear, _new_dropout, _normalise, _restore_dropout,
    _rotation_matrix, _transport_masks,
)
from .proposed import _encode, _rbf


def _spatial_neighbours(distances, pair_valid, count, cutoff):
    """Return at most ``count`` fixed AF3-coordinate neighbours within cutoff."""
    length = distances.shape[-1]
    count = min(count, max(length - 1, 1))
    identity = jnp.eye(length, dtype=bool)[None]
    valid = pair_valid & ~identity & (distances <= cutoff)
    ranked = jnp.where(valid, distances, jnp.inf)
    indices = jnp.argsort(ranked, axis=-1)[..., :count]
    selected_valid = jnp.take_along_axis(valid, indices, axis=2)
    return indices, selected_valid


def _multiscale_neighbours(
    distances, pair_valid, local_count, long_range_count, cutoff,
    include_sequence_neighbours=True,
):
    """Select fixed local and spatially diverse long-range neighbours.

    Sequence-adjacent residues are prioritised in the local budget even when
    their AF3 C-alpha distance exceeds ``cutoff``.  Long-range slots are filled
    greedily by farthest-point sampling outside the cutoff: the first point is
    farthest from the query and each subsequent point maximises its minimum
    distance from the query and the previously selected long-range points.
    """
    length = distances.shape[-1]
    local_count = min(local_count, max(length - 1, 1))
    long_range_count = min(long_range_count, max(length - 1, 1))
    residue_index = jnp.arange(length)
    identity = jnp.eye(length, dtype=bool)[None]
    sequence = (
        jnp.abs(residue_index[:, None] - residue_index[None, :]) == 1
    )[None]
    sequence = sequence & pair_valid if include_sequence_neighbours else jnp.zeros_like(pair_valid)

    local_valid = pair_valid & ~identity & (
        (distances <= cutoff) | sequence
    )
    # Negative scores put sequence neighbours first; the small distance term
    # gives deterministic ordering between i-1 and i+1.
    local_score = jnp.where(
        sequence, -1.0 + distances * 1e-6,
        jnp.where(local_valid, distances, jnp.inf),
    )
    local_index = jnp.argsort(local_score, axis=-1)[..., :local_count]
    selected_local_valid = jnp.take_along_axis(
        local_valid, local_index, axis=2
    )

    long_valid = pair_valid & ~identity & (distances > cutoff) & ~sequence

    def select_for_protein(protein_distances, protein_long_valid):
        def select_for_residue(query_index):
            candidates = protein_long_valid[query_index]
            min_separation = protein_distances[query_index]
            chosen = jnp.zeros((long_range_count,), dtype=jnp.int32)
            chosen_valid = jnp.zeros((long_range_count,), dtype=bool)

            def choose_one(step, state):
                indices, validity, available, current_min = state
                scores = jnp.where(available, current_min, -jnp.inf)
                index = jnp.argmax(scores)
                valid = jnp.any(available)
                indices = indices.at[step].set(index)
                validity = validity.at[step].set(valid)
                available = available.at[index].set(False)
                separation = protein_distances[index]
                current_min = jnp.minimum(current_min, separation)
                return indices, validity, available, current_min

            return jax.lax.fori_loop(
                0, long_range_count, choose_one,
                (chosen, chosen_valid, candidates, min_separation),
            )[:2]

        return jax.vmap(select_for_residue)(jnp.arange(length))

    long_index, selected_long_valid = jax.vmap(select_for_protein)(
        distances, long_valid
    )
    return (
        jnp.concatenate((local_index, long_index), axis=-1),
        jnp.concatenate((selected_local_valid, selected_long_valid), axis=-1),
    )


def init_sparse_transformer_params(
    key, *, single_dim, pair_dim, node_dim=128, edge_dim=64,
    aa_embedding_dim=32, sequence_separation_bins=65, radial_basis_size=16,
    radial_max_distance=20.0, encoder_layers=2, transformer_blocks=4,
    attention_heads=4, otd_latent_dim=16, flow_width=128, flow_depth=2,
    flow_steps=4, dropout_probability=0.5, dropout_temperature=1.0,
    backbone_atoms=4, af3_direct_features=False, local_otd_latent_dim=0,
    backbone_decoder="rigid", learned_attention_masks=True, decoder_otd_masks=False, decoder_only_otd=False, regional_heads=1, dense_pair_mlp=False, conditional_flow=False, calibrated_otd=False, **_,
):
    if decoder_only_otd and not (decoder_otd_masks and learned_attention_masks):
        raise ValueError("Exclusive OTD decoder requires active decoder masks")
    if backbone_atoms != 4:
        raise ValueError("the sparse Transformer requires an N-CA-C-O backbone")
    if backbone_decoder not in ("rigid", "torsion", "cartesian") or local_otd_latent_dim < 0:
        raise ValueError("Unsupported decoder or negative local OTD dimension")
    output_dim = {"torsion": 8, "rigid": 6, "cartesian": 12}[backbone_decoder]
    if node_dim % attention_heads:
        raise ValueError("node_dim must be divisible by attention_heads")
    if sequence_separation_bins < 3 or sequence_separation_bins % 2 == 0:
        raise ValueError("sequence_separation_bins must be odd and at least 3")
    if af3_direct_features and (node_dim != single_dim or edge_dim != pair_dim or encoder_layers != 0):
        raise ValueError("direct AF3 features require matching node/single and edge/pair dimensions and zero encoder layers")
    keys = iter(jax.random.split(
        key, 7 + 2 * encoder_layers + 9 * transformer_blocks
    ))
    if af3_direct_features:
        # Preserve every AF3 channel. Sequence and radial geometry enter as
        # separate attention biases, rather than a bottleneck on AF3 features.
        parameters = {
            "output": _linear(next(keys), node_dim, output_dim),
            "sequence_attention_bias": 0.02 * jax.random.normal(
                next(keys), (sequence_separation_bins, attention_heads)
            ),
            "radial_attention_bias": _linear(next(keys), radial_basis_size, attention_heads),
            "attention_otd": None,
            "blocks": [],
        }
    else:
        parameters = {
            "single_in": _linear(next(keys), single_dim, node_dim),
            "aa_embedding": 0.02 * jax.random.normal(next(keys), (21, aa_embedding_dim)),
            "node_fuse": _linear(next(keys), node_dim + aa_embedding_dim, node_dim),
            "pair_in": _linear(
                next(keys), pair_dim + sequence_separation_bins + radial_basis_size,
                edge_dim,
            ),
            "sequence_embedding": 0.02 * jax.random.normal(
                next(keys), (sequence_separation_bins, sequence_separation_bins)
            ),
            "node_encoder": [],
            "attention_otd": None,
            "blocks": [],
            "output": _linear(next(keys), node_dim, output_dim),
        }
    attention_otd = _new_dropout(
        next(keys), hidden_dim=otd_latent_dim, latent_dim=otd_latent_dim,
        flow_width=flow_width, flow_depth=flow_depth, flow_steps=flow_steps,
        decoder_layers=1, probability=dropout_probability,
        temperature=dropout_temperature,
    )
    parameters["attention_otd"] = nnx.to_pure_dict(nnx.state(attention_otd))
    for _ in range(encoder_layers):
        parameters["node_encoder"].append({
            "first": _linear(next(keys), node_dim, node_dim),
            "second": _linear(next(keys), node_dim, node_dim),
        })
    mask_input_dim = 2 * node_dim + edge_dim + otd_latent_dim + 2 * local_otd_latent_dim
    for _ in range(transformer_blocks):
        parameters["blocks"].append({
            "query": _linear(next(keys), node_dim, node_dim),
            "key": _linear(next(keys), node_dim, node_dim),
            "value": _linear(next(keys), node_dim, node_dim),
            "pair_bias": _linear(next(keys), edge_dim, attention_heads),
            "mask_hidden": _linear(next(keys), mask_input_dim, edge_dim),
            "mask_logits": _linear(next(keys), edge_dim, attention_heads),
            "attention_output": _linear(next(keys), node_dim, node_dim),
            "ffn_in": _linear(next(keys), node_dim, 4 * node_dim),
            "ffn_out": _linear(next(keys), 4 * node_dim, node_dim),
            # Attention must remain a material path to the structural decoder;
            # a small scale lets the deterministic residual stream bypass OTD.
            "attention_scale": jnp.asarray(1.0),
            "ffn_scale": jnp.asarray(0.1),
        })
    # Keep the initial structures close to AF3 without suppressing all
    # pathwise differences between transported attention realizations.
    parameters["output"]["weight"] *= 1e-3 if backbone_decoder == "torsion" else 1e-2
    if local_otd_latent_dim:
        local_key, output_key = jax.random.split(jax.random.fold_in(key, 712))
        local_otd = _new_dropout(
            local_key, hidden_dim=local_otd_latent_dim, latent_dim=local_otd_latent_dim,
            flow_width=flow_width, flow_depth=flow_depth, flow_steps=flow_steps,
            decoder_layers=1, probability=dropout_probability, temperature=dropout_temperature,
        )
        parameters["local_attention_otd"] = nnx.to_pure_dict(nnx.state(local_otd))
        # A direct innovation path keeps local variation from being cancelled
        # by attention normalization. It is learned along with the edge masks.
        parameters["stochastic_output"] = _linear(output_key,otd_latent_dim+local_otd_latent_dim,output_dim)
        parameters["stochastic_output"]["weight"] *= 1e-3
        # Coherent torsion perturbations accumulate along a chain; avoid
        # letting shared innovations drown out independent local modes at init.
        if backbone_decoder == "torsion":
            parameters["stochastic_output"]["weight"] = parameters["stochastic_output"]["weight"].at[:otd_latent_dim].multiply(0.1)
    if decoder_otd_masks:
        if not local_otd_latent_dim:
            raise ValueError("decoder OTD requires local and global latent codes")
        decoder_keys = jax.random.split(jax.random.fold_in(key, 813), 6)
        parameters["decoder_otd"] = {
            "pair_logits": _linear(decoder_keys[0], edge_dim, regional_heads),
            "mask_hidden": _linear(decoder_keys[1], node_dim + otd_latent_dim + (1 + regional_heads) * local_otd_latent_dim, node_dim),
            "mask_logits": _linear(decoder_keys[2], node_dim, 2 * node_dim),
            "first": _linear(decoder_keys[3], node_dim, node_dim),
            "second": _linear(decoder_keys[4], node_dim, node_dim),
            "output": _linear(decoder_keys[5], node_dim, output_dim),
        }
        # Preserve the warm-started deterministic predictor exactly at init.
        decoder = parameters["decoder_otd"]
        if decoder_only_otd:
            del parameters["output"], parameters["stochastic_output"]
            for block in parameters["blocks"]:
                del block["mask_hidden"], block["mask_logits"]
            third_key, mask_key = jax.random.split(jax.random.fold_in(key, 814))
            decoder["third"] = _linear(third_key, node_dim, node_dim)
            decoder["mask_logits"] = _linear(mask_key, node_dim, 3 * node_dim)
            # Small nonzero output lets gradients reach the flows immediately.
            decoder["output"]["weight"] *= 1e-2
        else:
            decoder["output"]["weight"] *= 0
    if dense_pair_mlp:
        if transformer_blocks or not (af3_direct_features and decoder_only_otd):
            raise ValueError("Direct AF3 OTD requires zero blocks and exclusive masked decoding")
        del parameters["sequence_attention_bias"], parameters["radial_attention_bias"]
        single_key, pair_key, heads_key = jax.random.split(jax.random.fold_in(key, 815), 3)
        parameters["single_mlp"] = _linear(single_key, single_dim, node_dim)
        parameters["pair_mlp"] = _linear(pair_key, pair_dim, 64)
        parameters["decoder_otd"]["pair_logits"] = _linear(heads_key, 64, regional_heads)
    if calibrated_otd:
        if not dense_pair_mlp or backbone_decoder != "rigid":
            raise ValueError("Calibrated OTD requires dense rigid decoding")
        centre_key, scale_key = jax.random.split(jax.random.fold_in(key, 816))
        parameters["local_centre"] = _linear(centre_key, node_dim, 6)
        parameters["local_centre"]["weight"] *= 1e-2
        parameters["local_scale"] = _linear(scale_key, node_dim, 2)
        parameters["local_scale"]["weight"] *= 1e-2
    if conditional_flow:
        if not dense_pair_mlp:
            raise ValueError("Conditional flow requires direct AF3 features")
        gkey, lkey = jax.random.split(jax.random.fold_in(key, 818))
        parameters["global_drift"] = _linear(gkey, node_dim + 64, 2 * otd_latent_dim)
        parameters["local_drift"] = _linear(lkey, node_dim + 64, 2 * local_otd_latent_dim)
        for name in ("global_drift", "local_drift"):
            parameters[name]["weight"] *= 0.01
    return parameters


def sample_sparse_transformer_backbone(
    parameters, batch, key, *, num_samples=4, node_dim=128, edge_dim=64,
    sequence_separation_bins=65, radial_basis_size=16,
    radial_max_distance=20.0, transformer_blocks=4, attention_heads=4,
    otd_latent_dim=16, flow_width=128, flow_depth=2, flow_steps=4,
    dropout_probability=0.5, dropout_temperature=1.0,
    spatial_cutoff=15.0, graph_neighbors=32, local_graph_neighbors=0,
    long_range_graph_neighbors=0, long_range_selection="farthest_point",
    include_sequence_neighbours=False, af3_direct_features=False,
    local_otd_latent_dim=0, backbone_decoder="rigid", max_torsion_delta=0.5,
    learned_attention_masks=True, decoder_otd_masks=False, decoder_only_otd=False, regional_heads=1, dense_pair_mlp=False, conditional_flow=False, calibrated_otd=False, regional_l2=False, signed_regional=False, global_key=None, local_key=None, **_,
):
    del transformer_blocks
    mask = batch["mask"]
    if af3_direct_features:
        if batch["single"].shape[-1] != node_dim or batch["pair"].shape[-1] != edge_dim:
            raise ValueError("direct AF3 features must match transformer dimensions")
        nodes = jnp.where(mask[..., None], _normalise(batch["single"]), 0)
        pair_valid = mask[:, :, None] & mask[:, None, :]
    else:
        nodes, edges, pair_valid, _ = _encode(
            parameters, batch, sequence_separation_bins=sequence_separation_bins,
            radial_basis_size=radial_basis_size,
            radial_max_distance=radial_max_distance,
        )
    reference = batch["backbone_pred"]
    # Experimental atom availability belongs to scoring, never conditioning.
    atom_mask = batch.get(
        "backbone_pred_atom_mask",
        jnp.broadcast_to(mask[..., None], reference.shape[:-1]),
    )
    if dense_pair_mlp:
        nodes = jax.nn.gelu(_apply_linear(parameters["single_mlp"], nodes))
        pair_hidden = jax.nn.gelu(_apply_linear(parameters["pair_mlp"], _normalise(batch["pair"])))
        logits = _apply_linear(parameters["decoder_otd"]["pair_logits"], pair_hidden)
        valid_pairs = pair_valid[..., None]
        if signed_regional:
            if not regional_l2:
                raise ValueError("Signed regional weights require centred L2 aggregation")
            weights_dense = jnp.tanh(logits)
        else:
            weights_dense = jax.nn.softmax(jnp.where(valid_pairs, logits, -1e30), axis=2)
        weights_dense = jnp.where(valid_pairs, weights_dense, 0)
    else:
        ca = reference[..., 1, :]
        distances = jnp.sqrt(
            jnp.sum((ca[:, :, None] - ca[:, None, :]) ** 2, axis=-1) + 1e-8
        )
        if long_range_graph_neighbors:
            if long_range_selection != "farthest_point":
                raise ValueError(
                    "the sparse Transformer only supports farthest_point "
                    "long-range selection"
                )
            if local_graph_neighbors + long_range_graph_neighbors != graph_neighbors:
                raise ValueError(
                    "local and long-range neighbour counts must sum to "
                    "graph_neighbors"
                )
            neighbour_index, neighbour_valid = _multiscale_neighbours(
                distances, pair_valid, local_graph_neighbors,
                long_range_graph_neighbors, spatial_cutoff,
                include_sequence_neighbours,
            )
        else:
            neighbour_index, neighbour_valid = _spatial_neighbours(
                distances, pair_valid, graph_neighbors, spatial_cutoff
            )
        neighbours = neighbour_index.shape[-1]
        if af3_direct_features:
            # Gather before normalisation: no dense LxL learned edge encoder.
            sparse_edges = _normalise(jnp.take_along_axis(
                batch["pair"], neighbour_index[..., None], axis=2
            ))
            half = sequence_separation_bins // 2
            separation = jnp.clip(neighbour_index - jnp.arange(mask.shape[1])[None, :, None], -half, half) + half
            sparse_distance = jnp.take_along_axis(distances, neighbour_index, axis=2)
            geometry_bias = parameters["sequence_attention_bias"][separation] + _apply_linear(
                parameters["radial_attention_bias"], _rbf(sparse_distance, radial_basis_size, radial_max_distance)
            )
        else:
            sparse_edges = jnp.take_along_axis(edges, neighbour_index[..., None], axis=2)

    def gather(values):
        return jax.vmap(lambda protein, indices: protein[indices])(
            values, neighbour_index
        )

    global_context = local_context = None
    if conditional_flow:
        count = jnp.maximum(mask.sum(axis=1, keepdims=True), 1)[..., None]
        pair_mean = jnp.where(valid_pairs, pair_hidden, 0).sum(axis=2) / count
        features = jnp.concatenate((_normalise(nodes), _normalise(pair_mean)), axis=-1)
        features = jnp.where(mask[..., None], features, 0)
        pooled = features.sum(axis=1, keepdims=True) / count
        global_context = _apply_linear(parameters["global_drift"], pooled)
        local_context = _apply_linear(parameters["local_drift"], features)

    if learned_attention_masks:
        flow = _restore_dropout(
            {"dropout": parameters["attention_otd"]}, hidden_dim=otd_latent_dim,
            latent_dim=otd_latent_dim, flow_width=flow_width,
            flow_depth=flow_depth, flow_steps=flow_steps, decoder_layers=1,
            probability=dropout_probability, temperature=dropout_temperature,
        )
        # One transported code per protein and sample. Broadcasting this code to
        # every edge induces a joint, correlated law over the complete kernel.
        global_valid = mask.any(axis=1, keepdims=True)
        default_global, default_local = jax.random.split(key) if local_otd_latent_dim else (key, key)
        global_key = default_global if global_key is None else global_key
        local_key = default_local if local_key is None else local_key
        codes, kinetic = _transport_masks(
            flow, global_key, global_valid, num_samples, flow_steps, velocity_context=global_context
        )
        codes = codes[:, :, 0]
        if local_otd_latent_dim:
            local_flow = _restore_dropout(
                {"dropout":parameters["local_attention_otd"]}, hidden_dim=local_otd_latent_dim,
                latent_dim=local_otd_latent_dim, flow_width=flow_width, flow_depth=flow_depth,
                flow_steps=flow_steps, decoder_layers=1, probability=dropout_probability,
                temperature=dropout_temperature,
            )
            local_codes, local_kinetic = _transport_masks(local_flow, local_key, mask, num_samples, flow_steps, velocity_context=local_context)
            kinetic = kinetic+local_kinetic
        else:
            local_codes = jnp.zeros((mask.shape[0],num_samples,mask.shape[1],0),dtype=codes.dtype)
    else:
        codes = jnp.zeros((mask.shape[0], num_samples, otd_latent_dim), dtype=reference.dtype)
        local_codes = jnp.zeros((mask.shape[0], num_samples, mask.shape[1], local_otd_latent_dim), dtype=reference.dtype)
        kinetic = jnp.asarray(0., dtype=reference.dtype)
    frames, frame_valid = backbone_frames(reference, atom_mask, 1e-8, jnp)
    identity = jnp.broadcast_to(jnp.eye(3, dtype=reference.dtype), frames.shape)
    frames = jnp.where(frame_valid[..., None, None], frames, identity)
    head_dim = node_dim // attention_heads

    if calibrated_otd or regional_l2:
        # Fixed independent quadrature draws keep normalization independent
        # of ensemble size and of the other samples in each evaluation chunk.
        gk, lk = jax.random.split(jax.random.PRNGKey(817))
        if calibrated_otd:
            pilot_g, _ = _transport_masks(flow, gk, global_valid, 16, flow_steps, velocity_context=global_context)
        pilot_l, _ = _transport_masks(local_flow, lk, mask, 16, flow_steps, velocity_context=local_context)
        local_mean = pilot_l.mean(axis=1)
        weights_dense *= jax.lax.rsqrt((weights_dense ** 2).sum(axis=2, keepdims=True) + 1e-8)

    def decode(code, local_code):
        h = nodes
        if not dense_pair_mlp:
            code_field = jnp.broadcast_to(
                code[:, None, None],
                (code.shape[0], mask.shape[1], neighbours, code.shape[-1]),
            )
            if local_otd_latent_dim:
                code_field = jnp.concatenate((code_field,
                    jnp.broadcast_to(local_code[:,:,None,:],(*code_field.shape[:3],local_otd_latent_dim)),
                    gather(local_code)),axis=-1)
        for block in parameters["blocks"]:
            normalised = _normalise(h)
            neighbour_h = gather(normalised)
            source_h = jnp.broadcast_to(
                normalised[:, :, None], neighbour_h.shape
            )
            q = _apply_linear(block["query"], normalised).reshape(
                *normalised.shape[:2], attention_heads, head_dim
            )
            k = _apply_linear(block["key"], neighbour_h).reshape(
                *neighbour_h.shape[:3], attention_heads, head_dim
            )
            v = _apply_linear(block["value"], neighbour_h).reshape(
                *neighbour_h.shape[:3], attention_heads, head_dim
            )
            logits = jnp.einsum("blhd,blnhd->blnh", q, k) / jnp.sqrt(head_dim)
            logits += _apply_linear(block["pair_bias"], sparse_edges)
            if af3_direct_features:
                logits += geometry_bias
            if learned_attention_masks and not decoder_otd_masks:
                mask_features = jnp.concatenate(
                    (source_h, neighbour_h, sparse_edges, code_field), axis=-1
                )
                mask_hidden = jax.nn.gelu(
                    _apply_linear(block["mask_hidden"], mask_features)
                )
                mask_logits = _apply_linear(block["mask_logits"], mask_hidden)
                # log(sigmoid(.)) applies the multiplicative OTD mask inside a
                # single stable softmax, avoiding division by a tiny mask sum.
                logits += jax.nn.log_sigmoid(mask_logits)
            floor = jnp.finfo(logits.dtype).min
            weights = jax.nn.softmax(
                jnp.where(neighbour_valid[..., None], logits, floor), axis=2
            )
            weights = jnp.where(neighbour_valid[..., None], weights, 0)
            # The same transported edge field also modulates values. Attention
            # renormalisation can otherwise cancel masks that are nearly
            # constant across a residue's neighbourhood, leaving a strong
            # deterministic bypass through the residual stream.
            if learned_attention_masks and not decoder_otd_masks:
                value_gate = 2.0 * jax.nn.sigmoid(mask_logits)
                v = v * value_gate[..., None]
            attended = jnp.einsum("blnh,blnhd->blhd", weights, v).reshape(
                *h.shape[:2], node_dim
            )
            h = h + block["attention_scale"] * _apply_linear(
                block["attention_output"], attended
            )
            ffn = jax.nn.gelu(_apply_linear(block["ffn_in"], _normalise(h)))
            h = h + block["ffn_scale"] * _apply_linear(block["ffn_out"], ffn)
            h = jnp.where(mask[..., None], h, 0)

        if not decoder_only_otd:
            components = _apply_linear(parameters["output"], _normalise(h))
        if decoder_otd_masks and learned_attention_masks:
            decoder = parameters["decoder_otd"]
            # AF3-conditioned sparse pair weights correlate local mask codes.
            if dense_pair_mlp:
                regional_input = local_code - local_mean if calibrated_otd or regional_l2 else local_code
                correlated = jnp.einsum("bijh,bjd->bihd", weights_dense, regional_input)
            else:
                pair_logits = _apply_linear(decoder["pair_logits"], sparse_edges)
                valid = neighbour_valid[..., None]
                pair_weights = jax.nn.softmax(jnp.where(valid, pair_logits, -1e30), axis=2)
                pair_weights = jnp.where(valid, pair_weights, 0)
                correlated = jnp.einsum("blnh,blnd->blhd", pair_weights, gather(local_code))
            correlated = correlated.reshape(*mask.shape, regional_heads * local_otd_latent_dim)
            global_field = jnp.broadcast_to(code[:, None, :], (*mask.shape, otd_latent_dim))
            mask_features = jnp.concatenate((_normalise(h), global_field, local_code, correlated), axis=-1)
            mask_logits = _apply_linear(decoder["mask_logits"], jax.nn.gelu(_apply_linear(decoder["mask_hidden"], mask_features)))
            layers = ("first", "second", "third") if decoder_only_otd else ("first", "second")
            gates = jnp.split(2 * jax.nn.sigmoid(mask_logits), len(layers), axis=-1)
            hidden = _normalise(h)
            for layer, gate in zip(layers, gates):
                hidden = jax.nn.gelu(_apply_linear(decoder[layer], hidden)) * gate
            decoded = _apply_linear(decoder["output"], hidden)
            components = decoded if decoder_only_otd else components + decoded
        if learned_attention_masks and local_otd_latent_dim and not decoder_otd_masks:
            innovation = jnp.concatenate((jnp.broadcast_to(code[:,None,:],(*mask.shape,otd_latent_dim)),local_code),axis=-1)
            components += _apply_linear(parameters["stochastic_output"],innovation-0.5)
        return components

    decode_many = jax.vmap(decode, in_axes=(1, 1), out_axes=1)
    components = decode_many(codes, local_codes)
    if calibrated_otd:
        pilot = decode_many(pilot_g[:, :, 0], pilot_l)
        mean = pilot.mean(axis=1, keepdims=True)
        variance = ((pilot - mean) ** 2).reshape(*pilot.shape[:-1], 2, 3).mean(axis=(1, 4))
        h = _normalise(nodes)
        centre = _apply_linear(parameters["local_centre"], h)
        # Initial per-axis scales: 0.1 Angstrom and 0.02 radians.
        scale = jax.nn.softplus(_apply_linear(parameters["local_scale"], h))
        scale *= jnp.array([0.1, 0.02]) / jnp.log(2.)
        gain = scale * jax.lax.rsqrt(variance + 1e-10)
        components = centre[:, None] + (components - mean) * jnp.repeat(gain, 3, axis=-1)[:, None]

    def transform(components):
        if backbone_decoder == "torsion":
            return decode_torsion_backbone(reference,atom_mask,mask,components,
                links=batch.get("backbone_pred_links"),max_torsion_delta=max_torsion_delta)
        if backbone_decoder == "cartesian":
            offsets = components.reshape(*mask.shape, 4, 3)
            displacement = jnp.einsum("blij,blaj->blai", frames, offsets)
            valid_atoms = atom_mask & mask[..., None]
            return jnp.where(valid_atoms[..., None], reference + displacement, reference)
        translation = jnp.einsum("blij,blj->bli", frames, components[..., :3])
        local_rotation = _rotation_matrix(components[..., 3:])
        rotation = frames @ local_rotation @ jnp.swapaxes(frames, -1, -2)
        offsets = reference - reference[..., 1:2, :]
        rotated = jnp.einsum("blij,blaj->blai", rotation, offsets)
        coordinates = reference[..., 1:2, :] + translation[..., None, :] + rotated
        valid_atoms = atom_mask & mask[..., None]
        return jnp.where(valid_atoms[..., None], coordinates, reference)

    coordinates = jax.vmap(transform, in_axes=1, out_axes=1)(components)
    return coordinates - reference[:, None], coordinates, kinetic
