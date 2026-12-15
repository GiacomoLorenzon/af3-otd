import jax
import jax.numpy as jnp
import numpy as np
from af3_otd.losses.core import multiscale_backbone_energy_score


def test_spatial_es_detects_dependence_only_for_nearby_residues():
    samples = jnp.broadcast_to(jnp.array([-1., 1.])[None,:,None,None,None], (1,2,3,4,3))
    target = jnp.ones_like(samples[:,0])
    mask = jnp.ones((1,3,4), bool)
    def score(x, distance):
        return multiscale_backbone_energy_score(
            x, target, mask, window_sizes=(1, 2), marginal_weight=0,
            intermediate_weight=0, global_weight=0, spatial_weight=1,
            spatial_ca=jnp.array([[[0.,0,0],[50.,0,0],[distance,0,0]]]),
            spatial_mask=mask[...,1])[0]
    flipped = samples.at[:,:,2].multiply(-1)
    assert score(flipped, 5.) > score(samples, 5.)
    np.testing.assert_allclose(score(flipped, 20.), score(samples, 20.), atol=1e-6)
    assert jnp.isfinite(jax.grad(score)(flipped, 5.)).all()


def test_relative_es_ignores_common_translation_and_isolated_residues():
    target = jnp.zeros((1, 3, 4, 3))
    def score(samples):
        return multiscale_backbone_energy_score(
            samples, target, jnp.ones(target.shape[:-1], bool), window_sizes=(1, 2),
            marginal_weight=0, intermediate_weight=0, global_weight=0, relative_weight=1,
            spatial_ca=jnp.array([[[0.,0,0],[4.,0,0],[50.,0,0]]]),
            spatial_mask=jnp.ones((1,3), bool))[0]
    x = jnp.ones((1, 2, 3, 4, 3)).at[:,:,2].set(100.)
    np.testing.assert_allclose(score(x), 0., atol=1e-6)
    moved = x.at[:,:,0].add(1.)
    np.testing.assert_allclose(score(moved), 1., atol=1e-5)
    assert jnp.isfinite(jax.grad(score)(moved)).all()
