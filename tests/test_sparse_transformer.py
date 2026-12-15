import jax
import jax.numpy as jnp
import numpy as np
import pytest

from af3_otd.model.sparse_transformer import (
    _multiscale_neighbours,
    init_sparse_transformer_params,
    sample_sparse_transformer_backbone,
)


def test_multiscale_neighbours_respect_budgets_sequence_and_long_range():
    # Residue 1 is spatially far from sequence neighbour 2, which must still
    # occupy a local slot. Long-range slots must remain outside the cutoff.
    coordinates = jnp.array([
        [0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [30.0, 0.0, 0.0],
        [0.0, 3.0, 0.0], [0.0, 0.0, 4.0], [20.0, 20.0, 0.0],
    ])
    distances = jnp.linalg.norm(
        coordinates[:, None] - coordinates[None, :], axis=-1
    )[None]
    pair_valid = jnp.ones((1, 6, 6), dtype=bool)
    indices, valid = _multiscale_neighbours(
        distances, pair_valid, local_count=3, long_range_count=2,
        cutoff=5.0, include_sequence_neighbours=True,
    )
    assert indices.shape == valid.shape == (1, 6, 5)
    assert bool(valid[0, 1, 0])
    assert int(indices[0, 1, 0]) in (0, 2)
    selected_long = indices[:, :, 3:]
    selected_long_distances = jnp.take_along_axis(
        distances, selected_long, axis=2
    )
    assert bool(jnp.all(jnp.where(valid[:, :, 3:], selected_long_distances > 5.0, True)))


@pytest.mark.parametrize('direct_features', [False, True])
@pytest.mark.parametrize('decoder,local_dim', [('rigid',0),('rigid',4),('torsion',4),('cartesian',4)])
def test_sparse_transformer_is_finite_masked_and_equivariant(direct_features,decoder,local_dim):
    length = 6
    settings = dict(
        node_dim=16, edge_dim=8, aa_embedding_dim=4,
        sequence_separation_bins=9, radial_basis_size=4, encoder_layers=0 if direct_features else 1,
        transformer_blocks=2, attention_heads=4, otd_latent_dim=4,
        flow_width=8, flow_depth=1, flow_steps=2, graph_neighbors=3,
        spatial_cutoff=15.0, af3_direct_features=direct_features,
        backbone_decoder=decoder,local_otd_latent_dim=local_dim,
        learned_attention_masks=not (decoder == "cartesian" or (decoder == "rigid" and local_dim == 4)),
    )
    single_dim, pair_dim = (16, 8) if direct_features else (7, 5)
    parameters = init_sparse_transformer_params(
        jax.random.PRNGKey(0), single_dim=single_dim, pair_dim=pair_dim, **settings
    )
    if direct_features:
        assert not {'single_in', 'pair_in', 'node_fuse', 'node_encoder'} & parameters.keys()
    ca = jnp.arange(length, dtype=jnp.float32)[:, None] * jnp.array([3.8, 0, 0])
    offsets = jnp.array([[-1.2, .3, 0], [0, 0, 0], [1.3, .2, 0], [2, .4, 0]])
    backbone = ca[:, None] + offsets
    batch = {
        "single": jax.random.normal(jax.random.PRNGKey(1), (1, length, single_dim)),
        "pair": jax.random.normal(jax.random.PRNGKey(2), (1, length, length, pair_dim)),
        "tokens": jnp.arange(length)[None],
        "mask": jnp.array([[True, True, True, True, True, False]]),
        "backbone_pred": backbone[None],
        "backbone_atom_mask": jnp.ones((1, length, 4), dtype=bool),
    }
    sample_settings = {
        name: settings[name] for name in (
            "node_dim", "edge_dim", "sequence_separation_bins",
            "radial_basis_size", "transformer_blocks", "attention_heads",
            "otd_latent_dim", "flow_width", "flow_depth", "flow_steps",
            "graph_neighbors", "spatial_cutoff",
            "af3_direct_features",
            "backbone_decoder", "local_otd_latent_dim", "learned_attention_masks",
        )
    }
    key = jax.random.PRNGKey(3)
    residuals, original, kinetic = sample_sparse_transformer_backbone(
        parameters, batch, key, num_samples=2, **sample_settings
    )
    assert residuals.shape == (1, 2, length, 4, 3)
    np.testing.assert_array_equal(np.asarray(residuals[:, :, -1]), 0)
    assert np.isfinite(np.asarray(original)).all()
    assert np.isfinite(float(kinetic))
    # Targets and their missing-atom pattern must not condition predictions.
    altered = dict(batch)
    altered["backbone_atom_mask"] = jnp.zeros_like(batch["backbone_atom_mask"])
    altered["backbone_true"] = jnp.full_like(batch["backbone_pred"], 999)
    _, independent, _ = sample_sparse_transformer_backbone(
        parameters, altered, key, num_samples=2, **sample_settings
    )
    np.testing.assert_array_equal(np.asarray(original), np.asarray(independent))
    # Different transported attention kernels must have a material path to
    # the structural output rather than collapsing behind a residual bypass.
    if settings["learned_attention_masks"]:
        assert float(jnp.sqrt(jnp.mean((original[:, 0] - original[:, 1]) ** 2))) > 1e-6
    else:
        np.testing.assert_array_equal(np.asarray(original[:, 0]), np.asarray(original[:, 1]))
        _, other_seed, _ = sample_sparse_transformer_backbone(
            parameters, batch, jax.random.PRNGKey(99), num_samples=1, **sample_settings)
        np.testing.assert_array_equal(np.asarray(original[:, :1]), np.asarray(other_seed))

    angle = .7
    rotation = jnp.array([
        [jnp.cos(angle), -jnp.sin(angle), 0],
        [jnp.sin(angle), jnp.cos(angle), 0], [0, 0, 1],
    ])
    translation = jnp.array([2., -3., 1.])
    moved = dict(batch)
    moved["backbone_pred"] = batch["backbone_pred"] @ rotation.T + translation
    _, transformed, _ = sample_sparse_transformer_backbone(
        parameters, moved, key, num_samples=2, **sample_settings
    )
    valid = batch["mask"][:, None, :, None, None]
    np.testing.assert_allclose(
        np.asarray(jnp.where(valid, transformed, 0)),
        np.asarray(jnp.where(valid, original @ rotation.T + translation, 0)),
        rtol=2e-4, atol=2e-4,
    )
