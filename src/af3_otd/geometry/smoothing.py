"""Local residual correlation with preserved empirical per-residue RMS."""
import math

import jax.numpy as jnp


def correlate_residuals(residuals, mask, backbone_mask=None, *, strength=0.0):
    """Mix adjacent displacement vectors, preserve zero means and local RMS.

    Shapes are [B,K,L,3], [B,L], [B,L-1]. The same scalar gain is used for
    all samples/components at a residue, preserving its vector RMS (not each
    component's variance or covariance). Near-total cancellations fall back
    to the original residuals rather than amplifying numerical noise.
    No coordinates are projected and no bond length is enforced.
    """
    if not math.isfinite(strength) or not 0 <= strength <= 1:
        raise ValueError('residual_smoothing must be finite and in [0,1]')
    if strength == 0:
        return residuals
    if residuals.ndim != 4 or mask.shape != (residuals.shape[0],residuals.shape[2]):
        raise ValueError('Expected residuals [B,K,L,3] and mask [B,L]')
    if backbone_mask is None or backbone_mask.shape != (mask.shape[0],max(mask.shape[1]-1,0)):
        raise ValueError('Residual smoothing requires backbone_mask [B,L-1]')
    if residuals.shape[2] < 2:
        centered=residuals-residuals.mean(axis=1,keepdims=True)
        return jnp.where(mask[:,None,:,None],centered,0.)
    links=backbone_mask & mask[:,:-1] & mask[:,1:]
    values=jnp.where(mask[:,None,:,None],residuals,0.)
    values=values-values.mean(axis=1,keepdims=True)
    zero=jnp.zeros_like(values[:,:,:1])
    left=jnp.concatenate([zero,values[:,:,:-1]*links[:,None,:,None]],axis=2)
    right=jnp.concatenate([values[:,:,1:]*links[:,None,:,None],zero],axis=2)
    edge_zero=jnp.zeros_like(mask[:,:1])
    degree=(jnp.concatenate([edge_zero,links],axis=-1).astype(values.dtype)
            +jnp.concatenate([links,edge_zero],axis=-1))
    neighbours=(left+right)/jnp.maximum(degree[:,None,:,None],1)
    mixed=jnp.where((degree>0)[:,None,:,None],
                     (1-strength)*values+strength*neighbours,values)
    mixed=mixed-mixed.mean(axis=1,keepdims=True)
    original_energy=jnp.mean(jnp.sum(values**2,axis=-1),axis=1)
    mixed_energy=jnp.mean(jnp.sum(mixed**2,axis=-1),axis=1)
    floor=1e-20
    # Divide RMS values, not energies: squaring a tiny denominator in the
    # division's reverse pass can overflow even when the forward ratio is 1.
    gain=jnp.sqrt(jnp.maximum(original_energy,floor))/jnp.sqrt(jnp.maximum(mixed_energy,floor))
    reliable=(mixed_energy>jnp.maximum(original_energy*1e-8,floor))
    correlated=jnp.where(reliable[:,None,:,None],mixed*gain[:,None,:,None],values)
    return jnp.where(mask[:,None,:,None],correlated,0.)


def residual_correlation_diagnostics(before, after, mask, backbone_mask):
    """Correlation is vector covariance normalized by neighbour vector RMS."""
    links=backbone_mask & mask[:,:-1] & mask[:,1:]
    count=jnp.maximum(links.sum(),1)
    def correlation(values):
        left,right=values[:,:,:-1],values[:,:,1:]
        dot=jnp.mean(jnp.sum(left*right,axis=-1),axis=1)
        energy_left=jnp.mean(jnp.sum(left**2,axis=-1),axis=1)
        energy_right=jnp.mean(jnp.sum(right**2,axis=-1),axis=1)
        denom=jnp.sqrt(jnp.maximum(energy_left*energy_right,1e-20))
        return jnp.where(links,dot/denom,0.).sum()/count
    def bond_difference(values):
        square=jnp.mean(jnp.sum((values[:,:,1:]-values[:,:,:-1])**2,axis=-1),axis=1)
        return jnp.sqrt(jnp.where(links,square,0.).sum()/count)
    energy_before=jnp.mean(jnp.sum(before**2,axis=-1),axis=1)
    energy_after=jnp.mean(jnp.sum(after**2,axis=-1),axis=1)
    active=mask & (energy_before>1e-20)
    ratio=jnp.sqrt(jnp.maximum(energy_after,1e-20)/jnp.maximum(energy_before,1e-20))
    return {
        'smoothing_neighbor_correlation_before':correlation(before),
        'smoothing_neighbor_correlation_after':correlation(after),
        'smoothing_bond_difference_before':bond_difference(before),
        'smoothing_bond_difference_after':bond_difference(after),
        'smoothing_rms_ratio':jnp.where(active,ratio,0.).sum()/jnp.maximum(active.sum(),1),
    }
