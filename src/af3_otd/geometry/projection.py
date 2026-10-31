"""Differentiable hard C-alpha bond-length retraction (not nearest-point fit)."""
import math

import jax
import jax.numpy as jnp
import numpy as np


def validate_projection_reference(item):
    """Host-side guard before JIT: a collapsed bond needs a usable AF direction."""
    reference = np.asarray(item['x_pred'])
    mask = np.asarray(item['mask'], dtype=bool)
    links = np.asarray(item['backbone_mask'], dtype=bool) & mask[:-1] & mask[1:]
    if not np.isfinite(reference[mask]).all():
        raise ValueError('C-alpha projection requires finite AF-reference coordinates')
    lengths = np.linalg.norm(np.diff(reference,axis=0),axis=-1)
    if np.any(lengths[links] <= 1e-6):
        raise ValueError('C-alpha projection requires nondegenerate AF-reference bond directions')


def _solve_tridiagonal(diagonal, off_diagonal, rhs):
    """Differentiable batched Thomas solve; no dense [L,L] matrices."""
    zero = jnp.zeros_like(diagonal[...,:1])
    lower = jnp.concatenate([zero,off_diagonal],axis=-1)
    upper = jnp.concatenate([off_diagonal,zero],axis=-1)
    def forward(state, row):
        previous_upper, previous_rhs = state
        lo, diag, up, value = row
        denominator = jnp.maximum(diag-lo*previous_upper,1e-8)
        next_upper = up/denominator
        next_rhs = (value-lo*previous_rhs)/denominator
        return (next_upper,next_rhs),(next_upper,next_rhs)
    initial = (jnp.zeros_like(rhs[...,0]),jnp.zeros_like(rhs[...,0]))
    _,(upper_reduced,rhs_reduced) = jax.lax.scan(forward,initial,
        tuple(jnp.moveaxis(value,-1,0) for value in (lower,diagonal,upper,rhs)))
    def backward(next_value,row):
        up,value = row
        current = value-up*next_value
        return current,current
    _,result = jax.lax.scan(backward,jnp.zeros_like(rhs[...,0]),
                            (upper_reduced,rhs_reduced),reverse=True)
    return jnp.moveaxis(result,0,-1)


def _relax_bonds(coordinates, reference_direction, links, bond_length):
    """Four minimum-norm linearized constraint corrections before retraction.

    Solve J J^T lambda = length_error and update x -= J^T lambda.
    The bond Jacobian yields a tridiagonal system, independent across gaps.
    Each step preserves each segment's centroid. The final exact retraction
    handles any residual nonlinear error; this is not a global nearest fit.
    """
    def step(_, values):
        bonds = values[:,:,1:]-values[:,:,:-1]
        squared = jnp.sum(bonds**2,axis=-1)
        lengths = jnp.sqrt(jnp.maximum(squared,1e-12))
        directions = jnp.where((squared>1e-12)[...,None],
            bonds/lengths[...,None],reference_direction[:,None])
        diagonal = jnp.broadcast_to(jnp.where(links[:,None],2.,1.),lengths.shape)
        off = -jnp.sum(directions[:,:,:-1]*directions[:,:,1:],axis=-1)
        off = jnp.where((links[:,:-1]&links[:,1:])[:,None],off,0.)
        rhs = jnp.where(links[:,None],lengths-bond_length,0.)
        multipliers = _solve_tridiagonal(diagonal,off,rhs)
        flux = multipliers[...,None]*directions
        zero = jnp.zeros_like(values[:,:,:1])
        return values+jnp.concatenate([flux,zero],axis=2)-jnp.concatenate([zero,flux],axis=2)
    return jax.lax.fori_loop(0,4,step,coordinates)


def project_ca_bond_lengths(coordinates, reference, mask, backbone_mask, *, bond_length=3.8):
    """Relax constraints, normalize bond vectors and preserve segment centroids.

    Inputs are [B,K,L,3], [B,L,3], [B,L], [B,L-1]. Gaps break the
    reconstruction. Valid consecutive links have the requested length to
    floating-point precision. This is an idempotent retraction onto a
    fixed-length chain manifold, not a Euclidean nearest-point projection.
    Collapsed proposed bonds use the AF-reference direction; reference bonds
    themselves must be nondegenerate. No experimental coordinates are used.
    A fixed 3.8 A constraint models a trans-like C-alpha trace, not cis bonds.
    """
    if not math.isfinite(bond_length) or bond_length <= 0:
        raise ValueError("bond_length must be finite and positive")
    if coordinates.ndim != 4 or coordinates.shape[-1] != 3:
        raise ValueError("coordinates must have shape [B,K,L,3]")
    b, _, length, _ = coordinates.shape
    if (reference.shape != (b,length,3) or mask.shape != (b,length)
            or backbone_mask.shape != (b,max(length-1,0))):
        raise ValueError("Reference/mask/backbone shapes do not match coordinates")
    if length < 2:
        return jnp.where(mask[:,None,:,None], coordinates, reference[:,None])
    links = backbone_mask & mask[:,:-1] & mask[:,1:]
    ref_bonds = reference[:,1:] - reference[:,:-1]
    ref_norm = jnp.sqrt(jnp.maximum(jnp.sum(ref_bonds**2,axis=-1,keepdims=True),1e-12))
    reference_direction = ref_bonds/ref_norm
    coordinates = _relax_bonds(coordinates,reference_direction,links,bond_length)
    bonds = coordinates[:,:,1:] - coordinates[:,:,:-1]
    # Floor the squared norm, not the norm's argument: nondegenerate vectors
    # normalize exactly, with finite gradients even for collapsed samples.
    squared = jnp.sum(bonds**2,axis=-1,keepdims=True)
    direction = jnp.where(squared > 1e-12,
        bonds/jnp.sqrt(jnp.maximum(squared,1e-12)), reference_direction[:,None])
    increments = jnp.where(links[:,None,:,None], bond_length*direction-bonds, 0.)
    correction = jnp.concatenate([jnp.zeros_like(coordinates[:,:,:1]),
                                  jnp.cumsum(increments,axis=2)],axis=2)
    segments = jnp.concatenate([jnp.zeros((b,1),dtype=jnp.int32),
                                jnp.cumsum(~links,axis=-1)],axis=-1)
    def segment_centres(values, ids, valid):
        count = jax.ops.segment_sum(valid.astype(values.dtype),ids,num_segments=length)
        sums = jax.vmap(lambda x: jax.ops.segment_sum(
            jnp.where(valid[:,None],x,0),ids,num_segments=length))(values)
        return (sums/jnp.maximum(count[None,:,None],1))[:,ids]
    centres = jax.vmap(segment_centres)(correction,segments,mask)
    projected = coordinates+correction-centres
    return jnp.where(mask[:,None,:,None],projected,reference[:,None])
