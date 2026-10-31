"""The current AF3-conditioned OTD residual model.

Single embeddings are encoded residue-wise and fused with row/column summaries
from a pair-embedding CNN. OTD transports Concrete neuron masks, which
multiplicatively gate the decoder layers. The decoder predicts uncentred
residual components in equivariant local backbone frames.
"""

from __future__ import annotations

import jax
import jax.numpy as jnp
from flax import nnx
import optimal_transport_dropout as otd

from af3_otd.geometry.frames import backbone_frames


def _linear(key, input_dim, output_dim):
    scale = jnp.sqrt(2.0 / input_dim)
    return {
        "weight": scale * jax.random.normal(key, (input_dim, output_dim)),
        "bias": jnp.zeros((output_dim,)),
    }


def _conv2d(key, input_dim, output_dim, kernel_size=3):
    scale = jnp.sqrt(2.0 / (kernel_size * kernel_size * input_dim))
    return {
        "weight": scale
        * jax.random.normal(key, (kernel_size, kernel_size, input_dim, output_dim)),
        "bias": jnp.zeros((output_dim,)),
    }


def _apply_linear(parameters, values):
    return values @ parameters["weight"] + parameters["bias"]


def _apply_conv2d(parameters, values, valid=None):
    convolved = jax.lax.conv_general_dilated(
        values,
        parameters["weight"],
        window_strides=(1, 1),
        padding="SAME",
        dimension_numbers=("NHWC", "HWIO", "NHWC"),
    )
    if valid is not None:
        # SAME padding otherwise gives the pair CNN an easy, artificial signal
        # for the termini. Renormalise each receptive field by its valid support
        # while retaining exactly the usual convolution in the interior.
        kernel_height, kernel_width = parameters["weight"].shape[:2]
        support = jax.lax.conv_general_dilated(
            valid[..., None].astype(values.dtype),
            jnp.ones((kernel_height, kernel_width, 1, 1), dtype=values.dtype),
            window_strides=(1, 1),
            padding="SAME",
            dimension_numbers=("NHWC", "HWIO", "NHWC"),
        )
        support_fraction = support / (kernel_height * kernel_width)
        convolved = jnp.where(
            support > 0,
            convolved / jnp.maximum(support_fraction, 1e-6),
            0,
        )
    return convolved + parameters["bias"]


def _normalise(values, eps=1e-5):
    mean = values.mean(axis=-1, keepdims=True)
    variance = jnp.mean((values - mean) ** 2, axis=-1, keepdims=True)
    return (values - mean) * jax.lax.rsqrt(variance + eps)


def _new_dropout(
    key,
    *,
    hidden_dim,
    latent_dim,
    flow_width,
    flow_depth,
    flow_steps,
    decoder_layers,
    probability,
    temperature,
):
    return otd.TransportedDropout(
        widths=(hidden_dim,) * decoder_layers,
        flow_widths=(flow_width,) * flow_depth,
        latent_dim=latent_dim,
        p=probability,
        temperature=temperature,
        integration_steps=flow_steps,
        integration_method="euler",
        rngs=nnx.Rngs(params=key),
    )


def init_params(
    key,
    *,
    single_dim,
    pair_dim,
    hidden_dim=256,
    latent_dim=64,
    decoder_layers=2,
    flow_width=64,
    flow_depth=1,
    flow_steps=8,
    pair_cnn_channels=16,
    pair_cnn_layers=2,
    pair_pointwise=False,
    pair_masked_convolution=False,
    pair_pooling_heads=0,
    pair_rich_initial_scale=0.0,
    pair_stochastic_dim=0,
    pair_stochastic_initial_scale=0.0,
    pair_correlation_dim=0,
    pair_correlation_heads=1,
    pair_correlation_initial_scale=0.0,
    pair_correlation_value_initial_scale=0.0,
    pair_message_passing=False,
    pair_message_initial_scale=0.1,
    dropout_probability=0.5,
    dropout_temperature=1.0,
    global_dropout_fraction=0.0,
    shared_mode_rank=0,
    shared_mode_initial_scale=0.01,
    stochastic_pair_masks=False,
    pair_mask_probability=0.5,
    pair_mask_temperature=1.0,
    backbone_atoms=1,
):
    """Initialise the pair-CNN, transported dropout and local-frame decoder."""
    if not 0.0 <= global_dropout_fraction <= 1.0:
        raise ValueError("global_dropout_fraction must be in [0, 1]")
    if shared_mode_rank < 0:
        raise ValueError("shared_mode_rank must be non-negative")
    if not 0.0 <= shared_mode_initial_scale < 1.0:
        raise ValueError("shared_mode_initial_scale must be in [0, 1)")
    if not 0.0 <= pair_rich_initial_scale < 1.0:
        raise ValueError("pair_rich_initial_scale must be in [0, 1)")
    if pair_stochastic_dim < 0:
        raise ValueError("pair_stochastic_dim must be non-negative")
    if not 0.0 <= pair_stochastic_initial_scale < 1.0:
        raise ValueError("pair_stochastic_initial_scale must be in [0, 1)")
    if pair_correlation_dim < 0:
        raise ValueError("pair_correlation_dim must be non-negative")
    if pair_correlation_heads < 1:
        raise ValueError("pair_correlation_heads must be positive")
    if not 0.0 <= pair_correlation_initial_scale < 1.0:
        raise ValueError("pair_correlation_initial_scale must be in [0, 1)")
    if not 0.0 <= pair_correlation_value_initial_scale < 1.0:
        raise ValueError(
            "pair_correlation_value_initial_scale must be in [0, 1)"
        )
    if stochastic_pair_masks and not pair_message_passing:
        raise ValueError("stochastic_pair_masks requires pair_message_passing")
    if not 0.0 <= pair_message_initial_scale < 1.0:
        raise ValueError("pair_message_initial_scale must be in [0, 1)")
    if pair_dim < 1 or pair_cnn_channels < 1 or pair_cnn_layers < 1:
        raise ValueError("The current model requires positive pair-CNN dimensions")

    # Indices 2 and 3 belonged to unused context layers. Keeping the split order
    # preserves seeded initialisation of all active layers and old checkpoints.
    keys = jax.random.split(key, 5 + decoder_layers)
    dropout = _new_dropout(
        keys[0],
        hidden_dim=hidden_dim,
        latent_dim=latent_dim,
        flow_width=flow_width,
        flow_depth=flow_depth,
        flow_steps=flow_steps,
        decoder_layers=decoder_layers,
        probability=dropout_probability,
        temperature=dropout_temperature,
    )
    parameters = {
        "dropout": nnx.to_pure_dict(nnx.state(dropout)),
        "mlp_encoder": _linear(keys[1], single_dim, hidden_dim),
        "decoder_mlp": [
            _linear(keys[4 + index], hidden_dim, hidden_dim)
            for index in range(decoder_layers)
        ],
        # C-alpha models predict one local translation. Backbone models predict
        # a local rigid transform: translation plus axis-angle rotation.
        "output": _linear(
            keys[4 + decoder_layers], hidden_dim, 6 if backbone_atoms == 4 else 3
        ),
    }
    parameters["output"]["weight"] *= 1e-3

    pair_key_count = pair_cnn_layers + 1 + (1 if pair_pooling_heads else 0) + (
        2 * decoder_layers + 1 if pair_message_passing else 0
    )
    pair_keys = jax.random.split(jax.random.fold_in(key, 271), pair_key_count)
    dimensions = [pair_dim] + [pair_cnn_channels] * pair_cnn_layers
    pair_layers = [
        (_linear if pair_pointwise else _conv2d)(
            pair_key, input_dim, output_dim
        )
        for pair_key, input_dim, output_dim in zip(
            pair_keys[:-1], dimensions[:-1], dimensions[1:]
        )
    ]
    parameters["pair_mlp" if pair_pointwise else "pair_cnn"] = pair_layers
    parameters["pair_fuse"] = _linear(
        pair_keys[pair_cnn_layers],
        hidden_dim + 2 * pair_cnn_channels,
        hidden_dim,
    )
    next_pair_key = pair_cnn_layers + 1
    if pair_pooling_heads:
        if pair_pooling_heads < 1:
            raise ValueError("pair_pooling_heads must be non-negative")
        parameters["pair_pool_attention"] = _linear(
            pair_keys[next_pair_key], pair_cnn_channels, pair_pooling_heads
        )
        rich_width = (2 + 2 * pair_pooling_heads) * pair_cnn_channels
        parameters["pair_rich_fuse"] = _linear(
            jax.random.fold_in(key, 887), rich_width, hidden_dim
        )
        parameters["pair_rich_scale"] = jnp.asarray(
            jnp.arctanh(pair_rich_initial_scale)
        )
        next_pair_key += 1
    if pair_message_passing:
        # A directional attention map and one message transform per decoder
        # layer let stochastic residue features induce pair-dependent
        # covariance.  The small initial scale keeps the new path close to the
        # residue-wise decoder at the start of training.
        parameters["pair_attention"] = _linear(
            pair_keys[next_pair_key], pair_cnn_channels, 1
        )
        message_keys = pair_keys[next_pair_key + 1 :]
        parameters["pair_message_down"] = [
            _linear(message_keys[2 * index], hidden_dim, pair_cnn_channels)
            for index in range(decoder_layers)
        ]
        parameters["pair_message_up"] = [
            _linear(message_keys[2 * index + 1], pair_cnn_channels, hidden_dim)
            for index in range(decoder_layers)
        ]
        parameters["pair_message_scale"] = jnp.asarray(
            jnp.arctanh(pair_message_initial_scale)
        )
    if shared_mode_rank:
        output_dim = 6 if backbone_atoms == 4 else 3
        mode_key = jax.random.fold_in(key, 619)
        parameters["shared_mode_output"] = _linear(
            mode_key, hidden_dim, shared_mode_rank * output_dim
        )
        parameters["shared_mode_output"]["weight"] *= 1e-3
        parameters["shared_mode_scale"] = jnp.asarray(
            jnp.arctanh(shared_mode_initial_scale)
        )
    if pair_stochastic_dim:
        interaction_keys = jax.random.split(jax.random.fold_in(key, 1231), 8)
        parameters["pair_stochastic_frame"] = _linear(
            interaction_keys[0], hidden_dim, pair_stochastic_dim
        )
        parameters["pair_stochastic_measured"] = _linear(
            interaction_keys[1], hidden_dim, pair_stochastic_dim
        )
        parameters["pair_stochastic_pair"] = _linear(
            interaction_keys[2], pair_cnn_channels, pair_stochastic_dim
        )
        parameters["pair_stochastic_difference"] = _linear(
            interaction_keys[3], pair_stochastic_dim, pair_stochastic_dim
        )
        parameters["pair_stochastic_product"] = _linear(
            interaction_keys[4], pair_stochastic_dim, pair_stochastic_dim
        )
        parameters["pair_stochastic_attention"] = _linear(
            interaction_keys[5], pair_stochastic_dim, 1
        )
        parameters["pair_stochastic_up_outgoing"] = _linear(
            interaction_keys[6], pair_stochastic_dim, hidden_dim
        )
        parameters["pair_stochastic_up_incoming"] = _linear(
            interaction_keys[7], pair_stochastic_dim, hidden_dim
        )
        parameters["pair_stochastic_scale"] = jnp.asarray(
            jnp.arctanh(pair_stochastic_initial_scale)
        )
    if pair_correlation_dim:
        correlation_keys = jax.random.split(jax.random.fold_in(key, 1597), 3)
        parameters["pair_correlation_mask"] = _linear(
            correlation_keys[0], hidden_dim * decoder_layers,
            pair_correlation_dim * pair_correlation_heads,
        )
        parameters["pair_correlation_attention"] = _linear(
            correlation_keys[1], pair_cnn_channels, pair_correlation_heads
        )
        parameters["pair_correlation_value"] = _linear(
            jax.random.fold_in(key, 1901), pair_cnn_channels,
            pair_correlation_dim * pair_correlation_heads,
        )
        parameters["pair_correlation_value_scale"] = jnp.asarray(
            jnp.arctanh(pair_correlation_value_initial_scale)
        )
        correlation_width = pair_correlation_dim * (
            4 if pair_correlation_heads == 1 else 7 * pair_correlation_heads
        )
        parameters["pair_correlation_up"] = _linear(
            correlation_keys[2], correlation_width, hidden_dim
        )
        parameters["pair_correlation_scale"] = jnp.asarray(
            jnp.arctanh(pair_correlation_initial_scale)
        )
    return parameters


def _restore_dropout(parameters, **configuration):
    dropout = _new_dropout(jax.random.PRNGKey(0), **configuration)
    state = nnx.state(dropout)
    nnx.replace_by_pure_dict(state, parameters["dropout"])
    nnx.update(dropout, state)
    return dropout


def _pair_context(
    parameters, residue_context, pair, mask, pair_masked_convolution=False
):
    pair_valid = mask[:, :, None] & mask[:, None, :]
    values = jnp.where(pair_valid[..., None], _normalise(pair), 0)
    pointwise = "pair_mlp" in parameters
    for layer in parameters.get("pair_mlp", parameters.get("pair_cnn", ())):
        valid = pair_valid if pair_masked_convolution else None
        transformed = (
            _apply_linear(layer, values)
            if pointwise else _apply_conv2d(layer, values, valid)
        )
        values = jax.nn.gelu(transformed)
        values = jnp.where(pair_valid[..., None], values, 0)
    row_count = jnp.maximum(pair_valid.sum(axis=2, keepdims=True), 1)
    column_count = jnp.maximum(pair_valid.sum(axis=1)[..., None], 1)
    row_summary = values.sum(axis=2) / row_count
    column_summary = values.sum(axis=1) / column_count
    fused = jax.nn.gelu(
        _apply_linear(
            parameters["pair_fuse"],
            jnp.concatenate((residue_context, row_summary, column_summary), axis=-1),
        )
    )
    if "pair_pool_attention" in parameters:
        row_variance = jnp.where(
            pair_valid[..., None], (values - row_summary[:, :, None]) ** 2, 0
        ).sum(axis=2) / row_count
        column_variance = jnp.where(
            pair_valid[..., None], (values - column_summary[:, None, :]) ** 2, 0
        ).sum(axis=1) / column_count
        row_std = jnp.sqrt(row_variance + 1e-6)
        column_std = jnp.sqrt(column_variance + 1e-6)

        logits = _apply_linear(parameters["pair_pool_attention"], values)
        floor = jnp.finfo(logits.dtype).min
        row_logits = jnp.where(pair_valid[..., None], logits, floor)
        column_logits = jnp.where(pair_valid[..., None], logits, floor)
        row_weights = jnp.where(
            pair_valid[..., None], jax.nn.softmax(row_logits, axis=2), 0
        )
        column_weights = jnp.where(
            pair_valid[..., None], jax.nn.softmax(column_logits, axis=1), 0
        )
        row_attention = jnp.einsum("bijh,bijc->bihc", row_weights, values)
        column_attention = jnp.einsum("bijh,bijc->bjhc", column_weights, values)
        rich = jnp.concatenate(
            (
                row_std,
                column_std,
                row_attention.reshape(row_attention.shape[:2] + (-1,)),
                column_attention.reshape(column_attention.shape[:2] + (-1,)),
            ),
            axis=-1,
        )
        fused = fused + jnp.tanh(parameters["pair_rich_scale"]) * jax.nn.gelu(
            _apply_linear(parameters["pair_rich_fuse"], rich)
        )
    return jnp.where(mask[..., None], fused, 0), values, pair_valid


def _pair_attention(parameters, pair_features, pair_valid):
    """Directional residue-to-residue weights derived from pair embeddings."""
    logits = _apply_linear(parameters["pair_attention"], pair_features)[..., 0]
    # Every valid residue attends to itself, so a valid row always has support.
    logits = jnp.where(pair_valid, logits, -jnp.inf)
    weights = jax.nn.softmax(logits, axis=-1)
    return jnp.where(pair_valid, weights, 0)


def _stochastic_pair_weights(
    key, base_weights, pair_valid, num_samples, probability, temperature
):
    """Apply one independent Concrete gate to every directed pair edge."""
    if not 0.0 < probability < 1.0:
        raise ValueError("pair_mask_probability must be in (0, 1)")
    if temperature <= 0.0:
        raise ValueError("pair_mask_temperature must be positive")
    eps = jnp.asarray(1e-6, dtype=base_weights.dtype)
    shape = (base_weights.shape[0], num_samples, *base_weights.shape[1:])
    uniform = jax.random.uniform(key, shape, minval=eps, maxval=1.0 - eps)
    prior_logit = jnp.log(probability) - jnp.log1p(-probability)
    logistic = jnp.log(uniform) - jnp.log1p(-uniform)
    gates = jax.nn.sigmoid((prior_logit + logistic) / temperature)
    weighted = base_weights[:, None] * gates
    weighted = jnp.where(pair_valid[:, None], weighted, 0.0)
    normalizer = jnp.maximum(weighted.sum(axis=-1, keepdims=True), eps)
    return weighted / normalizer


def _transport_masks(
    dropout, key, mask, num_samples, flow_steps, global_dropout_fraction=0.0
):
    """Transport local masks with an optional protein-shared channel block.

    Shared channels use one initial dropout draw per protein and ensemble
    member, broadcast to every residue. Remaining channels keep independent
    residue-level draws. Selecting whole channels, instead of interpolating
    masks, preserves the marginal dropout distribution.
    """
    if not 0.0 <= global_dropout_fraction <= 1.0:
        raise ValueError("global_dropout_fraction must be in [0, 1]")
    batch_size, length = mask.shape
    local_key, global_key = jax.random.split(key)
    keys = jax.random.split(local_key, num_samples * batch_size * length).reshape(
        num_samples, batch_size, length, -1
    )
    logits = jax.vmap(jax.vmap(jax.vmap(dropout.sample_initial_logits)))(keys)
    if global_dropout_fraction > 0.0:
        global_keys = jax.random.split(global_key, num_samples * batch_size).reshape(
            num_samples, batch_size, -1
        )
        global_logits = jax.vmap(jax.vmap(dropout.sample_initial_logits))(
            global_keys
        )
        shared_channels = int(logits.shape[-1] * global_dropout_fraction)
        channel_is_shared = jnp.arange(logits.shape[-1]) < shared_channels
        logits = jnp.where(
            channel_is_shared, global_logits[:, :, None, :], logits
        )
    step_size = 1.0 / flow_steps

    def integrate(initial_logits):
        def step(current, index):
            time = index / flow_steps
            velocity = jax.vmap(
                jax.vmap(dropout.velocity, in_axes=(None, 0)), in_axes=(None, 0)
            )(time, current)
            relaxed = jax.nn.sigmoid(current)
            mask_velocity = relaxed * (1.0 - relaxed) * velocity
            action = 0.5 * step_size * jnp.sum(mask_velocity**2, axis=-1)
            action = jnp.sum(jnp.where(mask, action, 0), axis=-1)
            action /= jnp.maximum(mask.sum(axis=-1), 1)
            return current + step_size * velocity, action

        final_logits, actions = jax.lax.scan(
            step, initial_logits, jnp.arange(flow_steps)
        )
        mask_logits = (
            final_logits if dropout.lifting is None else dropout.lifting(final_logits)
        )
        transported = jnp.clip(jax.nn.sigmoid(mask_logits), 1e-6, 1.0 - 1e-6)
        return jnp.where(mask[..., None], transported, 0), actions.sum(axis=0)

    transported, actions = jax.vmap(integrate)(logits)
    return jnp.moveaxis(transported, 0, 1), actions.mean()


def _shared_mode_masks(
    key, batch_size, num_samples, rank, probability, temperature
):
    """Centred Concrete masks shared by every residue of one protein."""
    if rank == 0:
        return jnp.zeros((batch_size, num_samples, 0))
    probability = jnp.asarray(probability)
    eps = jnp.asarray(1e-6)
    probability = jnp.clip(probability, eps, 1.0 - eps)
    uniform = jax.random.uniform(
        key, (batch_size, num_samples, rank), minval=eps, maxval=1.0 - eps
    )
    prior_logit = jnp.log(probability) - jnp.log1p(-probability)
    noise = jnp.log(uniform) - jnp.log1p(-uniform)
    relaxed = jax.nn.sigmoid((prior_logit + noise) / temperature)
    scale = jnp.sqrt(probability * (1.0 - probability))
    return (relaxed - probability) / scale


def _local_frames(coordinates, mask, eps=1e-8):
    previous = jnp.concatenate((coordinates[:, :1], coordinates[:, :-1]), axis=1)
    previous_2 = jnp.concatenate((coordinates[:, :2], coordinates[:, :-2]), axis=1)
    following = jnp.concatenate((coordinates[:, 1:], coordinates[:, -1:]), axis=1)
    following_2 = jnp.concatenate((coordinates[:, 2:], coordinates[:, -2:]), axis=1)
    has_previous = jnp.concatenate((jnp.zeros_like(mask[:, :1]), mask[:, :-1]), axis=1)
    has_following = jnp.concatenate((mask[:, 1:], jnp.zeros_like(mask[:, -1:])), axis=1)
    interior = has_previous & has_following
    tangent_raw = jnp.where(
        interior[..., None],
        following - previous,
        jnp.where(
            has_following[..., None], following - coordinates, coordinates - previous
        ),
    )
    tangent = tangent_raw / jnp.sqrt(
        jnp.sum(tangent_raw**2, axis=-1, keepdims=True) + eps
    )
    forward = jnp.where(
        interior[..., None],
        following - coordinates,
        jnp.where(
            has_following[..., None],
            following_2 - coordinates,
            coordinates - previous_2,
        ),
    )
    normal_raw = forward - jnp.sum(forward * tangent, axis=-1, keepdims=True) * tangent
    normal = normal_raw / jnp.sqrt(jnp.sum(normal_raw**2, axis=-1, keepdims=True) + eps)
    binormal = jnp.cross(tangent, normal)
    binormal /= jnp.sqrt(jnp.sum(binormal**2, axis=-1, keepdims=True) + eps)
    return jnp.where(
        mask[..., None, None], jnp.stack((tangent, normal, binormal), axis=-1), 0
    )


def _rotation_matrix(rotation_vector):
    """Differentiable Rodrigues map from axis-angle vectors to SO(3)."""
    x, y, z = jnp.moveaxis(rotation_vector, -1, 0)
    zero = jnp.zeros_like(x)
    skew = jnp.stack(
        (
            jnp.stack((zero, -z, y), axis=-1),
            jnp.stack((z, zero, -x), axis=-1),
            jnp.stack((-y, x, zero), axis=-1),
        ),
        axis=-2,
    )
    # The small offset makes the derivative well-defined at the exactly-zero
    # rotations produced by padded residues. It has negligible geometric
    # effect because every Rodrigues term is still multiplied by the skew
    # matrix, which is exactly zero at the origin.
    angle = jnp.sqrt(jnp.sum(rotation_vector**2, axis=-1) + 1e-12)
    sine_scale = jnp.sinc(angle / jnp.pi)
    cosine_scale = 0.5 * jnp.sinc(angle / (2 * jnp.pi)) ** 2
    identity = jnp.broadcast_to(jnp.eye(3, dtype=rotation_vector.dtype), skew.shape)
    return identity + sine_scale[..., None, None] * skew + cosine_scale[..., None, None] * (skew @ skew)


def _sample_fields(
    parameters,
    batch,
    key,
    *,
    num_samples=4,
    latent_dim=64,
    flow_width=64,
    flow_depth=1,
    flow_steps=8,
    dropout_probability=0.5,
    dropout_temperature=1.0,
    global_dropout_fraction=0.0,
    shared_mode_rank=0,
    shared_mode_initial_scale=0.01,
    stochastic_pair_masks=False,
    pair_mask_probability=0.5,
    pair_mask_temperature=1.0,
    pair_masked_convolution=False,
):
    """Sample uncentred residual fields and coordinates, shaped [B,K,L,3]."""
    mask = batch["mask"]
    context = jax.nn.gelu(
        _apply_linear(parameters["mlp_encoder"], _normalise(batch["single"]))
    )
    context, pair_features, pair_valid = _pair_context(
        parameters,
        jnp.where(mask[..., None], context, 0),
        batch["pair"],
        mask,
        pair_masked_convolution,
    )
    pair_weights = (
        _pair_attention(parameters, pair_features, pair_valid)
        if "pair_attention" in parameters
        else None
    )
    dropout = _restore_dropout(
        parameters,
        hidden_dim=context.shape[-1],
        latent_dim=latent_dim,
        flow_width=flow_width,
        flow_depth=flow_depth,
        flow_steps=flow_steps,
        decoder_layers=len(parameters["decoder_mlp"]),
        probability=dropout_probability,
        temperature=dropout_temperature,
    )
    mask_key, mode_key, pair_mask_key = jax.random.split(key, 3)
    neuron_masks, kinetic_action = _transport_masks(
        dropout, mask_key, mask, num_samples, flow_steps, global_dropout_fraction
    )
    shared_modes = _shared_mode_masks(
        mode_key,
        mask.shape[0],
        num_samples,
        shared_mode_rank,
        dropout_probability,
        dropout_temperature,
    )
    sample_pair_weights = (
        _stochastic_pair_weights(
            pair_mask_key,
            pair_weights,
            pair_valid,
            num_samples,
            pair_mask_probability,
            pair_mask_temperature,
        )
        if stochastic_pair_masks else None
    )
    reference = batch.get("backbone_pred", batch["x_pred"][:, :, None, :])
    if reference.shape[-2] == 4:
        atom_mask = batch.get(
            "backbone_atom_mask",
            jnp.broadcast_to(mask[..., None], reference.shape[:-1]),
        )
        frames, valid_frames = backbone_frames(reference, atom_mask, 1e-8, jnp)
        identity = jnp.broadcast_to(jnp.eye(3, dtype=reference.dtype), frames.shape)
        frames = jnp.where(valid_frames[..., None, None], frames, identity)
    else:
        frames = _local_frames(batch["x_pred"], mask)

    def decode(sample_masks, sample_modes, sample_pair_weights):
        values = context
        for layer_index, (layer, layer_mask) in enumerate(zip(
            parameters["decoder_mlp"],
            jnp.split(sample_masks, len(parameters["decoder_mlp"]), axis=-1),
        )):
            values = jax.nn.gelu(_apply_linear(layer, values)) * layer_mask
            if pair_weights is not None:
                weights = (
                    sample_pair_weights
                    if stochastic_pair_masks else pair_weights
                )
                compressed = _apply_linear(
                    parameters["pair_message_down"][layer_index], values
                )
                message = jnp.einsum("bij,bjc->bic", weights, compressed)
                message = _apply_linear(
                    parameters["pair_message_up"][layer_index], message
                )
                values = values + jnp.tanh(
                    parameters["pair_message_scale"]
                ) * message
            values = jnp.where(mask[..., None], values, 0)
        if "pair_correlation_mask" in parameters:
            local_code = _apply_linear(
                parameters["pair_correlation_mask"], sample_masks
            )
            logits = _apply_linear(
                parameters["pair_correlation_attention"], pair_features
            )
            pair_value = jnp.tanh(_apply_linear(
                parameters["pair_correlation_value"], pair_features
            ))
            value_scale = jnp.tanh(
                parameters["pair_correlation_value_scale"]
            )
            floor = jnp.finfo(logits.dtype).min
            valid = pair_valid[..., None]
            if logits.shape[-1] == 1:
                weights = jnp.where(
                    valid,
                    jax.nn.softmax(jnp.where(valid, logits, floor), axis=-2),
                    0,
                )[..., 0]
                value_gate = 1.0 + value_scale * pair_value
                correlated_code = jnp.einsum(
                    "bij,bijr,bjr->bir", weights, value_gate, local_code
                )
                combined_code = jnp.concatenate(
                    (
                        local_code,
                        correlated_code,
                        correlated_code - local_code,
                        correlated_code * local_code,
                    ),
                    axis=-1,
                )
            else:
                heads = logits.shape[-1]
                width = local_code.shape[-1] // heads
                local_heads = local_code.reshape(
                    local_code.shape[:-1] + (heads, width)
                )
                value_gate = 1.0 + value_scale * pair_value.reshape(
                    pair_value.shape[:-1] + (heads, width)
                )
                outgoing_weights = jnp.where(
                    valid,
                    jax.nn.softmax(jnp.where(valid, logits, floor), axis=-2),
                    0,
                )
                incoming_weights = jnp.where(
                    valid,
                    jax.nn.softmax(jnp.where(valid, logits, floor), axis=-3),
                    0,
                )
                outgoing = jnp.einsum(
                    "bijh,bijhr,bjhr->bihr",
                    outgoing_weights, value_gate, local_heads,
                )
                incoming = jnp.einsum(
                    "bijh,bijhr,bihr->bjhr",
                    incoming_weights, value_gate, local_heads,
                )
                combined_heads = jnp.concatenate(
                    (
                        local_heads,
                        outgoing,
                        incoming,
                        outgoing - local_heads,
                        incoming - local_heads,
                        outgoing * local_heads,
                        incoming * local_heads,
                    ),
                    axis=-1,
                )
                combined_code = combined_heads.reshape(
                    combined_heads.shape[:-2] + (-1,)
                )
            values = values + jnp.tanh(
                parameters["pair_correlation_scale"]
            ) * _apply_linear(parameters["pair_correlation_up"], combined_code)
            values = jnp.where(mask[..., None], values, 0)
        if "pair_stochastic_frame" in parameters:
            frame_code = _apply_linear(
                parameters["pair_stochastic_frame"], values
            )
            measured_code = _apply_linear(
                parameters["pair_stochastic_measured"], values
            )
            pair_code = _apply_linear(
                parameters["pair_stochastic_pair"], pair_features
            )
            difference = measured_code[:, None] - frame_code[:, :, None]
            product = measured_code[:, None] * frame_code[:, :, None]
            edge = jax.nn.gelu(
                pair_code
                + frame_code[:, :, None]
                + measured_code[:, None]
                + _apply_linear(
                    parameters["pair_stochastic_difference"], difference
                )
                + _apply_linear(parameters["pair_stochastic_product"], product)
            )
            logits = _apply_linear(
                parameters["pair_stochastic_attention"], edge
            )[..., 0]
            floor = jnp.finfo(logits.dtype).min
            outgoing_weights = jnp.where(
                pair_valid,
                jax.nn.softmax(jnp.where(pair_valid, logits, floor), axis=-1),
                0,
            )
            incoming_weights = jnp.where(
                pair_valid,
                jax.nn.softmax(jnp.where(pair_valid, logits, floor), axis=-2),
                0,
            )
            outgoing = jnp.einsum("bij,bijc->bic", outgoing_weights, edge)
            incoming = jnp.einsum("bij,bijc->bjc", incoming_weights, edge)
            message = _apply_linear(
                parameters["pair_stochastic_up_outgoing"], outgoing
            ) + _apply_linear(
                parameters["pair_stochastic_up_incoming"], incoming
            )
            values = values + jnp.tanh(
                parameters["pair_stochastic_scale"]
            ) * message
            values = jnp.where(mask[..., None], values, 0)
        components = _apply_linear(parameters["output"], values)
        if shared_mode_rank:
            mode_components = _apply_linear(
                parameters["shared_mode_output"], context
            ).reshape(context.shape[:-1] + (shared_mode_rank, components.shape[-1]))
            components = components + jnp.tanh(
                parameters["shared_mode_scale"]
            ) * jnp.einsum("br,blrq->blq", sample_modes, mode_components)
        if components.shape[-1] == 6 and reference.shape[-2] == 4:
            translation = jnp.einsum("blij,blj->bli", frames, components[..., :3])
            local_rotation = _rotation_matrix(components[..., 3:])
            global_rotation = frames @ local_rotation @ jnp.swapaxes(frames, -1, -2)
            centre = reference[..., 1, :]
            offsets = reference - centre[..., None, :]
            rotated = jnp.einsum("blij,blaj->blai", global_rotation, offsets)
            coordinates = centre[..., None, :] + translation[..., None, :] + rotated
            residual = coordinates - reference
        else:
            local = components.reshape(components.shape[:-1] + (1, 3))
            residual = jnp.einsum("blij,blaj->blai", frames, local)
        return jnp.where(mask[..., None, None], residual, 0)

    if sample_pair_weights is None:
        sample_pair_weights = jnp.zeros(
            (mask.shape[0], num_samples, mask.shape[1], mask.shape[1])
        )
    residuals = jax.vmap(decode, in_axes=(1, 1, 1), out_axes=1)(
        neuron_masks, shared_modes, sample_pair_weights
    )
    coordinates = reference[:, None] + residuals
    return residuals, coordinates, kinetic_action


def sample_residuals(parameters, batch, key, **kwargs):
    """Backward-compatible C-alpha samples shaped [B,K,L,3]."""
    residuals, coordinates, kinetic = _sample_fields(parameters, batch, key, **kwargs)
    atom_index = 1 if residuals.shape[-2] == 4 else 0
    return residuals[..., atom_index, :], coordinates[..., atom_index, :], kinetic


def sample_backbone_residuals(parameters, batch, key, **kwargs):
    """Sample N-CA-C-O residuals and coordinates shaped [B,K,L,4,3]."""
    residuals, coordinates, kinetic = _sample_fields(parameters, batch, key, **kwargs)
    if residuals.shape[-2] != 4:
        raise ValueError("checkpoint does not have an N-CA-C-O output head")
    return residuals, coordinates, kinetic
