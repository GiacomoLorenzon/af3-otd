import jax
import jax.numpy as jnp
import numpy as np

from af3_otd.model.proposed import (
    _multiscale_spatial_neighbours,
    init_proposed_params,
    sample_proposed_backbone,
)


def test_multiscale_neighbours_reserve_af3_spatial_shells():
    row = jnp.asarray([0.0, 5.0, 10.0, 14.0, 20.0, 25.0, 40.0, 70.0, 80.0])
    distances = jnp.broadcast_to(row[None, None], (1, 9, 9))
    valid_pairs = jnp.ones((1, 9, 9), dtype=bool)
    indices, valid = _multiscale_spatial_neighbours(
        distances, valid_pairs, count=8, local_cutoff=15.0
    )
    selected = np.asarray(indices[0, 0][valid[0, 0]])
    np.testing.assert_array_equal(selected, np.asarray([1, 2, 3, 4, 5, 6, 7]))


def _case():
    length = 6
    settings = dict(
        node_dim=16, edge_dim=8, aa_embedding_dim=4,
        sequence_separation_bins=9, radial_basis_size=4, encoder_layers=1,
        egnn_layers=2, otd_latent_dim=4, edge_otd_rank=3,
        flow_width=8, flow_depth=1,
        flow_steps=2,
    )
    parameters = init_proposed_params(
        jax.random.PRNGKey(0), single_dim=7, pair_dim=5, **settings
    )
    ca = jnp.arange(length, dtype=jnp.float32)[:, None] * jnp.array([3.8, 0, 0])
    offsets = jnp.array([[-1.2, .3, 0], [0, 0, 0], [1.3, .2, 0], [2, .4, 0]])
    backbone = ca[:, None] + offsets
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(1), (1, length, 7)),
        "pair": jax.random.normal(jax.random.PRNGKey(2), (1, length, length, 5)),
        "tokens": jnp.arange(length)[None],
        "mask": jnp.array([[True, True, True, True, True, False]]),
        "backbone_pred": backbone[None],
        "backbone_atom_mask": jnp.ones((1, length, 4), dtype=bool),
    }
    sample_settings = {
        name: settings[name] for name in (
            "node_dim", "edge_dim", "sequence_separation_bins",
            "radial_basis_size", "otd_latent_dim", "flow_width", "flow_depth",
            "flow_steps", "edge_otd_rank",
        )
    }
    return parameters, batch, sample_settings


def test_proposed_model_samples_finite_masked_backbones_and_has_gradients():
    parameters, batch, settings = _case()
    key = jax.random.PRNGKey(3)
    residuals, coordinates, kinetic = sample_proposed_backbone(
        parameters, batch, key, num_samples=2, **settings
    )
    assert residuals.shape == (1, 2, 6, 4, 3)
    np.testing.assert_array_equal(np.asarray(residuals[:, :, -1]), 0)
    assert np.isfinite(np.asarray(coordinates)).all()
    assert np.isfinite(float(kinetic))

    gradient = jax.grad(lambda p: jnp.mean(sample_proposed_backbone(
        p, batch, key, num_samples=2, **settings
    )[0] ** 2))(parameters)
    assert np.linalg.norm(np.asarray(gradient["output"]["weight"])) > 0
    assert np.linalg.norm(np.asarray(gradient["edge_mask_lift"]["weight"])) > 0


def test_proposed_model_is_pathwise_se3_equivariant():
    parameters, batch, settings = _case()
    key = jax.random.PRNGKey(4)
    _, original, _ = sample_proposed_backbone(
        parameters, batch, key, num_samples=2, **settings
    )
    angle = .7
    rotation = jnp.array([
        [jnp.cos(angle), -jnp.sin(angle), 0],
        [jnp.sin(angle), jnp.cos(angle), 0], [0, 0, 1],
    ])
    translation = jnp.array([2., -3., 1.])
    moved = dict(batch)
    moved["backbone_pred"] = batch["backbone_pred"] @ rotation.T + translation
    _, transformed, _ = sample_proposed_backbone(
        parameters, moved, key, num_samples=2, **settings
    )
    expected = original @ rotation.T + translation
    valid = batch["mask"][:, None, :, None, None]
    np.testing.assert_allclose(
        np.asarray(jnp.where(valid, transformed, 0)),
        np.asarray(jnp.where(valid, expected, 0)), rtol=2e-4, atol=2e-4,
    )
