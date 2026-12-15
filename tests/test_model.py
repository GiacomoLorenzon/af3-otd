import jax
import jax.numpy as jnp
import numpy as np

from af3_otd.model import init_params, sample_backbone_residuals, sample_residuals
from af3_otd.model.core import (
    _apply_conv2d,
    _new_dropout,
    _stochastic_pair_weights,
    _transport_masks,
)


def test_pair_convolution_normalises_valid_support_at_boundaries():
    values = jnp.ones((1, 5, 5, 1))
    valid = jnp.ones((1, 5, 5), dtype=bool)
    parameters = {
        "weight": jnp.ones((3, 3, 1, 1)),
        "bias": jnp.zeros((1,)),
    }

    result = _apply_conv2d(parameters, values, valid)

    np.testing.assert_allclose(result, 9.0)


def test_pair_convolution_ignores_padded_pair_cells():
    values = jnp.ones((1, 5, 5, 1))
    valid = jnp.zeros((1, 5, 5), dtype=bool).at[:, :3, :3].set(True)
    values = jnp.where(valid[..., None], values, 0.0)
    parameters = {
        "weight": jnp.ones((3, 3, 1, 1)),
        "bias": jnp.zeros((1,)),
    }

    result = _apply_conv2d(parameters, values, valid)

    np.testing.assert_allclose(result[:, :3, :3], 9.0)


def test_model_samples_masked_local_frame_residuals():
    length = 5
    params = init_params(
        jax.random.PRNGKey(0), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_depth=1,
        flow_steps=2, pair_cnn_channels=4,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(1), (1, length, 6)),
        "pair": jax.random.normal(jax.random.PRNGKey(2), (1, length, length, 4)),
        "x_pred": jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
                                [5., 4., 3.6], [0., 0., 0.]]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    residuals, coordinates, kinetic = sample_residuals(
        params, batch, jax.random.PRNGKey(3), num_samples=3,
        latent_dim=8, flow_width=8, flow_steps=2,
    )
    assert residuals.shape == (1, 3, length, 3)
    np.testing.assert_allclose(residuals[:, :, -1], 0.)
    np.testing.assert_allclose(coordinates, batch["x_pred"][:, None] + residuals)
    assert np.isfinite(kinetic)


def test_rich_pair_pooling_uses_multiple_summaries_and_respects_padding():
    length = 5
    params = init_params(
        jax.random.PRNGKey(60), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_depth=1,
        flow_steps=2, pair_cnn_channels=4, pair_pooling_heads=2,
        pair_rich_initial_scale=0.01,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(61), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(62), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
            [5., 4., 3.6], [0., 0., 0.]
        ]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    kwargs = dict(num_samples=3, latent_dim=8, flow_width=8, flow_steps=2)

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(63), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(63), **kwargs
    )
    gradients = jax.grad(loss)(params)
    np.testing.assert_allclose(residuals[:, :, -1], 0.0)
    assert np.linalg.norm(
        np.asarray(gradients["pair_pool_attention"]["weight"])
    ) > 0
    assert np.linalg.norm(
        np.asarray(gradients["pair_rich_fuse"]["weight"])
    ) > 0


def test_directional_pair_context_preserves_padding_and_has_gradients():
    length, valid_length = 6, 4
    params = init_params(
        jax.random.PRNGKey(91), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_steps=2,
        pair_cnn_channels=5,
        pair_context_layers=2, pair_context_heads=3, pair_context_dim=4,
        pair_context_initial_scale=0.01,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(92), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(93), (1, length, length, 4)
        ),
        "x_pred": jax.random.normal(jax.random.PRNGKey(94), (1, length, 3)),
        "mask": jnp.arange(length)[None] < valid_length,
    }
    kwargs = dict(num_samples=2, latent_dim=8, flow_width=8, flow_steps=2)

    def loss(parameters):
        samples, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(95), **kwargs
        )
        return jnp.square(samples).sum()

    samples, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(95), **kwargs
    )
    gradients = jax.grad(loss)(params)
    assert np.allclose(np.asarray(samples[:, :, valid_length:]), 0)
    assert len(params["pair_context_blocks"]) == 2
    for block in gradients["pair_context_blocks"]:
        assert np.isfinite(np.asarray(block["pair_attention"]["weight"])).all()
        assert np.linalg.norm(np.asarray(block["pair_attention"]["weight"])) > 0
        assert np.linalg.norm(np.asarray(block["up"]["weight"])) > 0
    assert all(np.isfinite(np.asarray(x)).all() for x in jax.tree.leaves(gradients))


def test_global_dropout_channels_are_shared_across_residues():
    dropout = _new_dropout(
        jax.random.PRNGKey(30), hidden_dim=8, latent_dim=4,
        flow_width=4, flow_depth=1, flow_steps=2, decoder_layers=2,
        probability=0.5, temperature=1.0,
    )
    mask = jnp.asarray([[True, True, True, False]])
    shared, _ = _transport_masks(
        dropout, jax.random.PRNGKey(31), mask, num_samples=3, flow_steps=2,
        global_dropout_fraction=1.0,
    )
    local, _ = _transport_masks(
        dropout, jax.random.PRNGKey(31), mask, num_samples=3, flow_steps=2,
        global_dropout_fraction=0.0,
    )

    np.testing.assert_allclose(shared[:, :, 0], shared[:, :, 1])
    np.testing.assert_allclose(shared[:, :, 1], shared[:, :, 2])
    np.testing.assert_allclose(shared[:, :, 3], 0.0)
    assert not np.allclose(np.asarray(local[:, :, 0]), np.asarray(local[:, :, 1]))


def test_global_dropout_fraction_is_validated():
    dropout = _new_dropout(
        jax.random.PRNGKey(32), hidden_dim=8, latent_dim=4,
        flow_width=4, flow_depth=1, flow_steps=1, decoder_layers=1,
        probability=0.5, temperature=1.0,
    )
    with np.testing.assert_raises(ValueError):
        _transport_masks(
            dropout, jax.random.PRNGKey(33), jnp.ones((1, 2), dtype=bool),
            num_samples=2, flow_steps=1, global_dropout_fraction=1.1,
        )


def test_otd_joint_coordinate_field_couples_one_draw_across_residues():
    length = 5
    params = init_params(
        jax.random.PRNGKey(120), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, decoder_layers=2,
        flow_width=8, flow_depth=1, flow_steps=2,
        pair_cnn_channels=4, joint_coordinate_latent_dim=6,
        joint_coordinate_layers=2, joint_coordinate_initial_scale=0.1,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(121), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(122), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [7.6, .2, 0.],
            [11.4, .4, 0.], [0., 0., 0.],
        ]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    kwargs = dict(
        num_samples=3, latent_dim=8, flow_width=8, flow_steps=2,
        joint_coordinate_latent_dim=6, joint_coordinate_layers=2,
        joint_coordinate_initial_scale=0.1,
    )

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(123), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(123), **kwargs
    )
    gradients = jax.grad(loss)(params)

    assert residuals.shape == (1, 3, length, 3)
    np.testing.assert_allclose(residuals[:, :, -1], 0.0)
    assert not np.allclose(residuals[:, 0, :4], residuals[:, 1, :4])
    for name in (
        "joint_coordinate_down", "joint_coordinate_attention",
        "joint_coordinate_value", "joint_coordinate_fuse",
    ):
        leaves = jax.tree.leaves(gradients[name])
        assert all(np.isfinite(np.asarray(leaf)).all() for leaf in leaves)
        assert any(np.linalg.norm(np.asarray(leaf)) > 0 for leaf in leaves)


def test_otd_structural_flow_is_equivariant_and_flow_matching_is_trainable():
    length = 4
    ca = jnp.stack(
        (jnp.arange(length) * 3.8, jnp.zeros(length), jnp.zeros(length)), axis=-1
    )
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    reference = ca[:, None, :] + offsets[None]
    target = reference.at[2:, :, 1].add(.25)
    atom_mask = jnp.ones((1, length, 4), dtype=bool)
    mask = jnp.ones((1, length), dtype=bool)
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(131), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(132), (1, length, length, 4)
        ),
        "x_pred": reference[None, :, 1],
        "backbone_pred": reference[None],
        "backbone_true": target[None],
        "backbone_atom_mask": atom_mask,
        "mask": mask,
        "backbone_mask": jnp.ones((1, length - 1), dtype=bool),
    }
    params = init_params(
        jax.random.PRNGKey(130), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, decoder_layers=2,
        flow_width=8, flow_depth=1, flow_steps=2,
        pair_cnn_channels=4, backbone_atoms=4,
        joint_coordinate_latent_dim=6, joint_coordinate_layers=2,
        joint_coordinate_initial_scale=0.1, structural_flow_steps=3,
        structural_flow_base_scale=0.1,
    )
    kwargs = dict(
        num_samples=2, latent_dim=8, flow_width=8, flow_steps=2,
        joint_coordinate_latent_dim=6, joint_coordinate_layers=2,
        joint_coordinate_initial_scale=0.1, structural_flow_steps=3,
        structural_flow_base_scale=0.1,
    )
    key = jax.random.PRNGKey(133)
    _, coordinates, _, flow_loss = sample_backbone_residuals(
        params, batch, key, return_flow_loss=True, **kwargs
    )
    assert np.isfinite(flow_loss)

    angle = .6
    rotation = jnp.asarray([
        [jnp.cos(angle), -jnp.sin(angle), 0.],
        [jnp.sin(angle), jnp.cos(angle), 0.],
        [0., 0., 1.],
    ])
    translation = jnp.asarray([2., -3., 1.])
    transformed = dict(batch)
    transformed["backbone_pred"] = batch["backbone_pred"] @ rotation.T + translation
    transformed["backbone_true"] = batch["backbone_true"] @ rotation.T + translation
    transformed["x_pred"] = transformed["backbone_pred"][..., 1, :]
    _, moved, _, _ = sample_backbone_residuals(
        params, transformed, key, return_flow_loss=True, **kwargs
    )
    np.testing.assert_allclose(
        moved, coordinates @ rotation.T + translation, rtol=2e-5, atol=2e-5
    )

    def loss(parameters):
        return sample_backbone_residuals(
            parameters, batch, key, return_flow_loss=True, **kwargs
        )[3]

    gradients = jax.grad(loss)(params)
    base_leaves = jax.tree.leaves(gradients["structural_flow_base"])
    assert all(np.isfinite(np.asarray(leaf)).all() for leaf in base_leaves)
    for name in (
        "structural_flow_state", "structural_flow_time",
        "structural_flow_velocity", "structural_flow_pair_down",
        "structural_flow_pair_up", "structural_flow_geometry",
        "structural_flow_geometry_attention",
    ):
        leaves = jax.tree.leaves(gradients[name])
        assert all(np.isfinite(np.asarray(leaf)).all() for leaf in leaves)
        assert any(np.linalg.norm(np.asarray(leaf)) > 0 for leaf in leaves)


def test_low_rank_shared_modes_are_stochastic_and_differentiable():
    length = 4
    params = init_params(
        jax.random.PRNGKey(40), single_dim=6, pair_dim=4, hidden_dim=16,
        latent_dim=8, decoder_layers=2, flow_width=8, flow_steps=2,
        pair_cnn_channels=4, backbone_atoms=4, shared_mode_rank=3,
        shared_mode_initial_scale=0.01,
    )
    ca = jnp.stack(
        (jnp.arange(length) * 3.8, jnp.zeros(length), jnp.zeros(length)), axis=-1
    )
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    backbone = ca[None, :, None, :] + offsets[None, None, :, :]
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(41), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(42), (1, length, length, 4)
        ),
        "x_pred": backbone[:, :, 1],
        "backbone_pred": backbone,
        "mask": jnp.ones((1, length), dtype=bool),
    }
    kwargs = dict(
        num_samples=4, latent_dim=8, flow_width=8, flow_steps=2,
        shared_mode_rank=3, shared_mode_initial_scale=0.01,
    )

    def loss(parameters):
        residuals, _, _ = sample_backbone_residuals(
            parameters, batch, jax.random.PRNGKey(43), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_backbone_residuals(
        params, batch, jax.random.PRNGKey(43), **kwargs
    )
    gradients = jax.grad(loss)(params)
    assert residuals.shape == (1, 4, length, 4, 3)
    assert np.var(np.asarray(residuals), axis=1).mean() > 0
    assert np.linalg.norm(
        np.asarray(gradients["shared_mode_output"]["weight"])
    ) > 0
    assert np.isfinite(np.asarray(gradients["shared_mode_scale"])).all()


def test_stochastic_pair_weights_are_masked_normalized_and_sample_specific():
    base = jnp.asarray([[
        [.5, .3, .2, 0.], [.2, .5, .3, 0.],
        [.3, .2, .5, 0.], [0., 0., 0., 0.],
    ]])
    valid = jnp.asarray([[
        [True, True, True, False], [True, True, True, False],
        [True, True, True, False], [False, False, False, False],
    ]])
    weights = _stochastic_pair_weights(
        jax.random.PRNGKey(50), base, valid, num_samples=4,
        probability=0.5, temperature=1.0,
    )
    assert weights.shape == (1, 4, 4, 4)
    np.testing.assert_allclose(weights[:, :, :3].sum(axis=-1), 1.0)
    np.testing.assert_allclose(weights[:, :, 3], 0.0)
    assert not np.allclose(np.asarray(weights[:, 0]), np.asarray(weights[:, 1]))


def test_pair_interaction_combines_stochastic_residue_codes():
    length = 5
    params = init_params(
        jax.random.PRNGKey(70), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_depth=1,
        flow_steps=2, pair_cnn_channels=4, pair_stochastic_dim=3,
        pair_stochastic_initial_scale=0.01,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(71), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(72), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
            [5., 4., 3.6], [0., 0., 0.]
        ]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    kwargs = dict(num_samples=3, latent_dim=8, flow_width=8, flow_steps=2)

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(73), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(73), **kwargs
    )
    gradients = jax.grad(loss)(params)
    np.testing.assert_allclose(residuals[:, :, -1], 0.0)
    for name in (
        "pair_stochastic_frame", "pair_stochastic_measured",
        "pair_stochastic_pair", "pair_stochastic_difference",
        "pair_stochastic_product", "pair_stochastic_attention",
        "pair_stochastic_up_outgoing", "pair_stochastic_up_incoming",
    ):
        assert all(
            np.isfinite(np.asarray(x)).all() for x in jax.tree.leaves(gradients[name])
        )
    assert np.linalg.norm(
        np.asarray(gradients["pair_stochastic_pair"]["weight"])
    ) > 0


def test_pair_correlation_diffuses_dropout_codes_and_respects_padding():
    length = 5
    params = init_params(
        jax.random.PRNGKey(80), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_depth=1,
        flow_steps=2, pair_cnn_channels=4, pair_correlation_dim=3,
        pair_correlation_initial_scale=0.01,
        pair_correlation_value_initial_scale=0.01,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(81), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(82), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
            [5., 4., 3.6], [0., 0., 0.]
        ]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    kwargs = dict(num_samples=3, latent_dim=8, flow_width=8, flow_steps=2)

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(83), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(83), **kwargs
    )
    gradients = jax.grad(loss)(params)
    np.testing.assert_allclose(residuals[:, :, -1], 0.0)
    for name in (
        "pair_correlation_mask", "pair_correlation_attention",
        "pair_correlation_value", "pair_correlation_up",
    ):
        assert all(
            np.isfinite(np.asarray(x)).all() for x in jax.tree.leaves(gradients[name])
        )
    assert np.linalg.norm(
        np.asarray(gradients["pair_correlation_attention"]["weight"])
    ) > 0
    assert np.linalg.norm(
        np.asarray(gradients["pair_correlation_mask"]["weight"])
    ) > 0
    assert np.linalg.norm(
        np.asarray(gradients["pair_correlation_value"]["weight"])
    ) > 0
    assert np.isfinite(
        np.asarray(gradients["pair_correlation_value_scale"])
    ).all()


def test_multihead_bidirectional_pair_correlation_has_finite_gradients():
    length = 5
    params = init_params(
        jax.random.PRNGKey(84), single_dim=6, pair_dim=4,
        hidden_dim=16, latent_dim=8, flow_width=8, flow_depth=1,
        flow_steps=2, pair_cnn_channels=4, pair_correlation_dim=3,
        pair_correlation_heads=4, pair_correlation_initial_scale=0.01,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(85), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(86), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
            [5., 4., 3.6], [0., 0., 0.]
        ]]),
        "mask": jnp.asarray([[True, True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, True, False]]),
    }
    kwargs = dict(num_samples=3, latent_dim=8, flow_width=8, flow_steps=2)

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(87), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(87), **kwargs
    )
    gradients = jax.grad(loss)(params)
    assert params["pair_correlation_attention"]["weight"].shape[-1] == 4
    assert params["pair_correlation_mask"]["weight"].shape[-1] == 12
    np.testing.assert_allclose(residuals[:, :, -1], 0.0)
    for name in (
        "pair_correlation_mask", "pair_correlation_attention",
        "pair_correlation_up",
    ):
        assert all(
            np.isfinite(np.asarray(x)).all()
            for x in jax.tree.leaves(gradients[name])
        )
        assert np.linalg.norm(
            np.asarray(gradients[name]["weight"])
        ) > 0


def test_backbone_head_preserves_ca_sampling_api():
    length = 4
    params = init_params(
        jax.random.PRNGKey(4), single_dim=6, pair_dim=4, hidden_dim=16,
        latent_dim=8, flow_width=8, flow_steps=2, pair_cnn_channels=4,
        backbone_atoms=4,
    )
    ca = jnp.stack((jnp.arange(length) * 3.8, jnp.zeros(length), jnp.zeros(length)), axis=-1)
    atom_offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1.0, 0.]])
    backbone = ca[None, :, None, :] + atom_offsets[None, None, :, :]
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(5), (1, length, 6)),
        "pair": jax.random.normal(jax.random.PRNGKey(6), (1, length, length, 4)),
        "x_pred": backbone[:, :, 1], "backbone_pred": backbone,
        "mask": jnp.ones((1, length), dtype=bool),
    }
    kwargs = dict(num_samples=2, latent_dim=8, flow_width=8, flow_steps=2)
    full_residuals, full_coordinates, _ = sample_backbone_residuals(
        params, batch, jax.random.PRNGKey(7), **kwargs
    )
    ca_residuals, ca_coordinates, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(7), **kwargs
    )
    assert full_residuals.shape == (1, 2, length, 4, 3)
    np.testing.assert_allclose(ca_residuals, full_residuals[..., 1, :])
    np.testing.assert_allclose(ca_coordinates, full_coordinates[..., 1, :])
    reference_distances = np.linalg.norm(
        np.asarray(backbone)[:, :, :, None] - np.asarray(backbone)[:, :, None, :], axis=-1
    )
    sampled_distances = np.linalg.norm(
        np.asarray(full_coordinates)[..., :, None, :] - np.asarray(full_coordinates)[..., None, :, :], axis=-1
    )
    np.testing.assert_allclose(
        sampled_distances,
        np.broadcast_to(reference_distances[:, None], sampled_distances.shape),
        atol=1e-5,
    )

    def sampled_coordinate_norm(parameters):
        _, sampled_coordinates, _ = sample_backbone_residuals(
            parameters, batch, jax.random.PRNGKey(7), **kwargs
        )
        return jnp.mean(sampled_coordinates**2)

    gradients = jax.grad(sampled_coordinate_norm)(params)
    assert all(
        np.isfinite(np.asarray(leaf)).all()
        for leaf in jax.tree.leaves(gradients)
    )

    padded_batch = {
        **batch,
        "mask": batch["mask"].at[:, -1].set(False),
        "backbone_pred": batch["backbone_pred"].at[:, -1].set(0),
        "x_pred": batch["x_pred"].at[:, -1].set(0),
    }

    def padded_coordinate_norm(parameters):
        _, sampled_coordinates, _ = sample_backbone_residuals(
            parameters, padded_batch, jax.random.PRNGKey(8), **kwargs
        )
        return jnp.mean(sampled_coordinates**2)

    padded_gradients = jax.grad(padded_coordinate_norm)(params)
    assert all(
        np.isfinite(np.asarray(leaf)).all()
        for leaf in jax.tree.leaves(padded_gradients)
    )


def test_pair_message_branch_is_differentiable_and_respects_padding():
    length = 4
    params = init_params(
        jax.random.PRNGKey(20), single_dim=6, pair_dim=4, hidden_dim=16,
        latent_dim=8, decoder_layers=2, flow_width=8, flow_steps=2,
        pair_cnn_channels=4, pair_message_passing=True,
        stochastic_pair_masks=True,
    )
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(21), (1, length, 6)),
        "pair": jax.random.normal(
            jax.random.PRNGKey(22), (1, length, length, 4)
        ),
        "x_pred": jnp.asarray([[
            [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [0., 0., 0.]
        ]]),
        "mask": jnp.asarray([[True, True, True, False]]),
        "backbone_mask": jnp.asarray([[True, True, False]]),
    }
    kwargs = dict(
        num_samples=3, latent_dim=8, flow_width=8, flow_steps=2,
        stochastic_pair_masks=True, pair_mask_probability=0.5,
        pair_mask_temperature=1.0,
    )

    def loss(parameters):
        residuals, _, _ = sample_residuals(
            parameters, batch, jax.random.PRNGKey(23), **kwargs
        )
        return jnp.mean(residuals**2)

    residuals, _, _ = sample_residuals(
        params, batch, jax.random.PRNGKey(23), **kwargs
    )
    gradients = jax.grad(loss)(params)
    assert residuals.shape == (1, 3, length, 3)
    np.testing.assert_allclose(residuals[:, :, -1], 0.)
    assert np.isfinite(np.asarray(gradients["pair_attention"]["weight"])).all()
    assert np.linalg.norm(np.asarray(gradients["pair_attention"]["weight"])) > 0
    assert all(
        np.isfinite(np.asarray(leaf)).all()
        for leaf in jax.tree.leaves((
            gradients["pair_message_down"], gradients["pair_message_up"]
        ))
    )


def test_pointwise_pair_encoder_uses_no_spatial_kernel():
    params = init_params(
        jax.random.PRNGKey(90), single_dim=6, pair_dim=4, hidden_dim=16,
        latent_dim=8, decoder_layers=2, flow_width=8, flow_steps=2,
        pair_cnn_channels=5, pair_cnn_layers=3, pair_pointwise=True,
        pair_pooling_heads=2, pair_rich_initial_scale=0.01,
        pair_message_passing=True, pair_message_initial_scale=0.01,
    )

    assert "pair_mlp" in params
    assert "pair_cnn" not in params
    assert all(layer["weight"].ndim == 2 for layer in params["pair_mlp"])
    np.testing.assert_allclose(
        np.tanh(np.asarray(params["pair_message_scale"])), 0.01, rtol=1e-5
    )


def test_otd_equivariant_coordinate_gnn_is_pathwise_se3_equivariant():
    length = 5
    ca = jnp.stack((
        jnp.arange(length) * 3.8, jnp.sin(jnp.arange(length)), jnp.zeros(length)
    ), axis=-1)
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[:, None] + offsets[None]
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(201), (1, length, 6)),
        "pair": jax.random.normal(jax.random.PRNGKey(202), (1, length, length, 4)),
        "x_pred": reference[None, :, 1], "backbone_pred": reference[None],
        "backbone_atom_mask": jnp.ones((1, length, 4), dtype=bool),
        "mask": jnp.ones((1, length), dtype=bool),
        "backbone_mask": jnp.ones((1, length - 1), dtype=bool),
    }
    params = init_params(
        jax.random.PRNGKey(200), single_dim=6, pair_dim=4, hidden_dim=16,
        latent_dim=8, decoder_layers=2, flow_width=8, flow_steps=2,
        pair_cnn_channels=4, backbone_atoms=4, joint_coordinate_latent_dim=6,
        equivariant_coordinate_layers=2,
    )
    kwargs = dict(
        num_samples=3, latent_dim=8, flow_width=8, flow_steps=2,
        joint_coordinate_latent_dim=6, equivariant_coordinate_layers=2,
    )
    key = jax.random.PRNGKey(203)
    residuals, coordinates, _ = sample_backbone_residuals(params, batch, key, **kwargs)
    angle = .7
    rotation = jnp.asarray([
        [jnp.cos(angle), -jnp.sin(angle), 0.],
        [jnp.sin(angle), jnp.cos(angle), 0.], [0., 0., 1.],
    ])
    translation = jnp.asarray([2., -1., 3.])
    moved_batch = dict(batch)
    moved_batch["backbone_pred"] = batch["backbone_pred"] @ rotation.T + translation
    moved_batch["x_pred"] = moved_batch["backbone_pred"][..., 1, :]
    _, moved, _ = sample_backbone_residuals(params, moved_batch, key, **kwargs)
    np.testing.assert_allclose(
        moved, coordinates @ rotation.T + translation, rtol=3e-5, atol=3e-5
    )
    assert not np.allclose(residuals[:, 0], residuals[:, 1])

    def loss(parameters):
        return jnp.mean(sample_backbone_residuals(
            parameters, batch, key, **kwargs
        )[0] ** 2)

    gradients = jax.grad(loss)(params)["equivariant_coordinate_blocks"]
    assert all(np.isfinite(np.asarray(x)).all() for x in jax.tree.leaves(gradients))
    assert any(np.linalg.norm(np.asarray(x)) > 0 for x in jax.tree.leaves(gradients))
