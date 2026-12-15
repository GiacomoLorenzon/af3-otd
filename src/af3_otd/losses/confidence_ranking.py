"""Supervise confidence derived from the ensemble, without prediction heads."""
import jax
import jax.numpy as jnp

from af3_otd.geometry.confidence import (
    backbone_pae_matrix, ca_lddt_error_profile, lddt_proxy_profile,
)


def _error_and_rank(prediction, target, valid, key):
    """Compare each valid entry with one random valid peer in the same protein."""
    def per_protein(x, y, mask, rng):
        x, y, mask = x.ravel(), y.ravel(), mask.ravel()
        count = jnp.maximum(mask.sum(), 1)
        indices = jnp.nonzero(mask, size=mask.size)[0]
        peer = indices[jax.random.randint(rng, x.shape, 0, count)]
        direction = jnp.sign(y - y[peer])
        ranked = mask & (direction != 0)
        penalty = jax.nn.softplus(-direction * (x - x[peer]))
        rank = jnp.where(ranked, penalty, 0).sum() / jnp.maximum(ranked.sum(), 1)
        mae = jnp.where(mask, jnp.abs(x - y), 0).sum() / count
        return mae, rank

    values = jax.vmap(per_protein)(prediction, target, valid, jax.random.split(key, len(target)))
    return tuple(value.mean() for value in values)


def confidence_loss(samples, batch, key):
    reference = batch["backbone_pred"]
    truth = reference + batch["backbone_residual"]
    mask = batch["backbone_atom_mask"]
    structures = reference[:, None] + samples
    ca = reference[..., 1, :]
    observed, valid = ca_lddt_error_profile(
        ca, truth[..., 1, :], mask=mask[..., 1], array_module=jnp)
    proxy, active = lddt_proxy_profile(
        structures[..., 1, :], ca, mask=mask[..., 1], temperature=0.1, array_module=jnp)
    k1, k2 = jax.random.split(key)
    # Units of 10 pLDDT points and 5 Angstrom keep the two errors comparable.
    local, local_rank = _error_and_rank(
        proxy.mean(1) * 10, observed * 10, valid & active.all(axis=1), k1)
    pae, support = backbone_pae_matrix(truth, reference, atom_mask=mask, array_module=jnp)
    ensemble, _ = backbone_pae_matrix(structures, reference, atom_mask=mask, array_module=jnp)
    pair, pair_rank = _error_and_rank(
        jnp.minimum(ensemble, 31.75).mean(1) / 5, pae / 5, support, k2)
    return local + pair + local_rank + pair_rank, {
        "confidence_local_mae_scaled": local, "confidence_pae_mae_scaled": pair,
        "confidence_local_rank": local_rank, "confidence_pae_rank": pair_rank,
    }
