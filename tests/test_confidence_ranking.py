import jax
import jax.numpy as jnp

from af3_otd.losses.confidence_ranking import _error_and_rank, confidence_loss


def test_order_and_empty_support():
    key = jax.random.PRNGKey(3)
    y = jnp.arange(12.0)[None, :]
    valid = jnp.ones_like(y, dtype=bool)
    assert _error_and_rank(y, y, valid, key)[1] < _error_and_rank(-y, y, valid, key)[1]
    assert _error_and_rank(y, y, ~valid, key) == (0, 0)


def test_ensemble_gradients_and_padding():
    key = jax.random.PRNGKey(42)
    reference = jax.random.normal(key, (2, 6, 4, 3))
    mask = jnp.ones(reference.shape[:-1], dtype=bool).at[:, -1].set(False)
    batch = dict(backbone_pred=reference, backbone_atom_mask=mask,
                 backbone_residual=reference * 0.4)
    samples = jax.random.normal(key, (2, 3, 6, 4, 3))
    (loss, _), grad = jax.jit(jax.value_and_grad(confidence_loss, has_aux=True))(
        samples, batch, key)
    assert jnp.isfinite(loss) and jnp.isfinite(grad).all()
    assert jnp.any(grad != 0)
    assert jnp.all(grad[:, :, -1] == 0)
