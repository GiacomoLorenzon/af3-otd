"""Smooth C-alpha lDDT error proxy on fixed AF-reference contacts."""
from __future__ import annotations

import math
import numpy as np
from af3_otd.geometry.frames import backbone_frames, trace_frames


def backbone_pae_matrix(coordinates, reference, *, atom_mask=None, array_module=np):
    """Exact directional PAE from N-CA-C frames and measured C-alpha points."""
    xp = array_module
    coordinates, reference = xp.asarray(coordinates), xp.asarray(reference)
    if coordinates.shape[-3:] != reference.shape[-3:] or coordinates.shape[-2] != 4:
        raise ValueError("Expected matching [...,L,4,3] N-CA-C-O arrays")
    if atom_mask is None:
        atom_mask = xp.ones(reference.shape[:-1], dtype=bool)
    else:
        atom_mask = xp.asarray(atom_mask, dtype=bool)
    extra = coordinates.ndim - reference.ndim
    expand = lambda value, trailing: value.reshape(
        value.shape[:-trailing] + (1,) * extra + value.shape[-trailing:]
    )
    reference_frames, reference_valid = backbone_frames(reference, atom_mask, 1e-8, xp)
    frames, valid = backbone_frames(coordinates, expand(atom_mask, 2), 1e-8, xp)
    frames = xp.where(valid[..., None, None], frames, expand(reference_frames, 3))
    points, reference_points = coordinates[..., 1, :], reference[..., 1, :]
    relative = points[..., None, :, :] - points[..., :, None, :]
    reference_relative = reference_points[..., None, :, :] - reference_points[..., :, None, :]
    local = xp.einsum("...ica,...ijc->...ija", frames, relative)
    reference_local = xp.einsum("...ica,...ijc->...ija", reference_frames, reference_relative)
    squared = xp.sum((local - expand(reference_local, 3)) ** 2, axis=-1)
    error = xp.where(
        squared > 0,
        xp.sqrt(xp.maximum(squared, xp.asarray(1e-16, dtype=squared.dtype))),
        0,
    )
    residue_mask = atom_mask[..., :3].all(axis=-1)
    support = reference_valid[..., :, None] & residue_mask[..., None, :] & ~xp.eye(reference.shape[-3], dtype=bool)
    return xp.where(expand(support, 2), error, 0), support




def pae_proxy_matrix(coordinates, reference, *, mask=None, backbone_mask=None, array_module=np):
    """Directional C-alpha PAE error relative to fixed AF reference [..,L,L].

    Row i defines the frame, column j the measured residue (as in evaluation).
    Pair support is fixed on AF, not on the samples/target. Degenerate sample
    frames fall back to reference orientation, rather than dropping pairs.
    Ensemble dimensions follow reference batch dimensions, before [L,3].
    """
    xp = array_module
    coordinates,reference=xp.asarray(coordinates),xp.asarray(reference)
    if coordinates.shape[-2:] != reference.shape[-2:] or coordinates.ndim < reference.ndim:
        raise ValueError('Coordinate/reference shapes do not match')
    if mask is None:
        mask=xp.ones(reference.shape[:-1],dtype=bool)
    else:
        mask=xp.asarray(mask,dtype=bool)
    eps=1e-8
    reference_frames,reference_valid=trace_frames(reference,mask,eps,xp,backbone_mask)
    extra=coordinates.ndim-reference.ndim
    def expand(value,trailing):
        return value.reshape(value.shape[:-trailing]+(1,)*extra+value.shape[-trailing:])
    expanded_mask=expand(mask,1)
    expanded_links=None if backbone_mask is None else expand(backbone_mask,1)
    frames,valid=trace_frames(coordinates,expanded_mask,eps,xp,expanded_links)
    reference_frames_expanded=expand(reference_frames,3)
    frames=xp.where(valid[...,None,None],frames,reference_frames_expanded)
    relative=coordinates[...,None,:,:]-coordinates[...,:,None,:]
    local=xp.einsum('...ica,...ijc->...ija',frames,relative)
    ref_relative=reference[...,None,:,:]-reference[...,:,None,:]
    ref_local=xp.einsum('...ica,...ijc->...ija',reference_frames,ref_relative)
    squared=xp.sum((local-expand(ref_local,3))**2,axis=-1)
    error=xp.where(squared>0,xp.sqrt(xp.maximum(squared,eps**2)),0.)
    support=(reference_valid[...,:,None] & mask[...,None,:]
             & ~xp.eye(reference.shape[-2],dtype=bool))
    return xp.where(expand(support,2),error,0.),support


def lddt_proxy_threshold_profile(coordinates, reference, *, mask=None, temperature=0.1,
                                 cutoff=15.0, array_module=np):
    """Return four per-residue soft threshold errors and contact support.

    Sigmoid thresholds approximate the hard lDDT error at .5, 1, 2, 4 A.
    Subtract the sigmoid floor so identical structures have exactly zero
    error. Contacts are fixed on reference, not recomputed on the target.
    This is a C-alpha proxy, not AF3's atom-level pLDDT head.
    Coordinates may have extra ensemble axes after reference batch axes.
    Pass jax.numpy as array_module for differentiable training.
    """
    if not math.isfinite(temperature) or temperature <= 0:
        raise ValueError("temperature must be finite and positive")
    if not math.isfinite(cutoff) or cutoff <= 0:
        raise ValueError("cutoff must be finite and positive")
    xp = array_module
    coordinates, reference = xp.asarray(coordinates), xp.asarray(reference)
    extra = coordinates.ndim - reference.ndim
    if reference.ndim < 2 or reference.shape[-1] != 3 or extra < 0:
        raise ValueError("Expected reference [...,L,3] and matching sample coordinates")
    if coordinates.shape[-2:] != reference.shape[-2:]:
        raise ValueError("Coordinate/reference length mismatch")
    if mask is None:
        mask = xp.ones(reference.shape[:-1], dtype=bool)
    else:
        mask = xp.asarray(mask, dtype=bool)
        if mask.shape != reference.shape[:-1]:
            raise ValueError("Reference/mask shape mismatch")
    eps = 1e-8
    def distances(x):
        delta = x[..., :, None, :] - x[..., None, :, :]
        return xp.sqrt(xp.sum(delta**2, axis=-1) + eps)
    reference_distances = distances(reference)
    contacts = (mask[..., :, None] & mask[..., None, :]
                & ~xp.eye(reference.shape[-2], dtype=bool)
                & (reference_distances < cutoff))
    expanded_shape = reference_distances.shape[:-2] + (1,) * extra + reference_distances.shape[-2:]
    delta = distances(coordinates) - reference_distances.reshape(expanded_shape)
    smooth_absolute = xp.sqrt(delta**2 + eps) - math.sqrt(eps)
    thresholds = xp.asarray((.5, 1., 2., 4.), dtype=delta.dtype)
    def sigmoid(value):
        return xp.exp(-xp.logaddexp(0., -value))
    floor = sigmoid(-thresholds / temperature)
    error = (sigmoid((smooth_absolute[..., None] - thresholds) / temperature) - floor) / (1. - floor)
    error = xp.clip(error, 0., 1.)
    expanded_contacts = contacts.reshape(expanded_shape)
    count = expanded_contacts.sum(axis=-1)
    profile = xp.where(expanded_contacts[..., None], error, 0).sum(axis=-2)
    profile /= xp.maximum(count, 1)[..., None]
    active = xp.broadcast_to(count > 0, profile.shape[:-1])
    return xp.where(active[..., None], profile, 0), active


def backbone_lddt_threshold_profile(
    coordinates,
    reference,
    *,
    atom_mask=None,
    temperature=0.1,
    cutoff=15.0,
    array_module=np,
):
    """Per-atom soft-lDDT profile for the represented N-CA-C-O backbone.

    Every valid backbone atom is a centre and every other valid backbone atom
    within the fixed AF3-reference cutoff is a neighbour. The four channels
    use the standard lDDT thresholds 0.5, 1, 2 and 4 Angstrom. Sample and
    target contacts are never used to redefine the support.
    """
    if not math.isfinite(temperature) or temperature <= 0:
        raise ValueError("temperature must be finite and positive")
    if not math.isfinite(cutoff) or cutoff <= 0:
        raise ValueError("cutoff must be finite and positive")
    xp = array_module
    coordinates, reference = xp.asarray(coordinates), xp.asarray(reference)
    if reference.ndim < 3 or reference.shape[-2:] != (4, 3):
        raise ValueError("Expected reference [...,L,4,3]")
    extra = coordinates.ndim - reference.ndim
    if extra < 0 or coordinates.shape[-3:] != reference.shape[-3:]:
        raise ValueError("Coordinate/reference backbone shapes do not match")
    if atom_mask is None:
        atom_mask = xp.ones(reference.shape[:-1], dtype=bool)
    else:
        atom_mask = xp.asarray(atom_mask, dtype=bool)
        if atom_mask.shape != reference.shape[:-1]:
            raise ValueError("Reference/atom-mask shape mismatch")

    length = reference.shape[-3]
    atom_count = length * 4
    reference_flat = reference.reshape(reference.shape[:-3] + (atom_count, 3))
    coordinate_flat = coordinates.reshape(
        coordinates.shape[:-3] + (atom_count, 3)
    )
    valid = atom_mask.reshape(atom_mask.shape[:-2] + (atom_count,))
    eps = 1e-8

    def distances(values):
        delta = values[..., :, None, :] - values[..., None, :, :]
        return xp.sqrt(xp.sum(delta**2, axis=-1) + eps)

    reference_distances = distances(reference_flat)
    contacts = (
        valid[..., :, None]
        & valid[..., None, :]
        & ~xp.eye(atom_count, dtype=bool)
        & (reference_distances < cutoff)
    )
    expanded_shape = (
        reference_distances.shape[:-2]
        + (1,) * extra
        + reference_distances.shape[-2:]
    )
    delta = distances(coordinate_flat) - reference_distances.reshape(expanded_shape)
    smooth_absolute = xp.sqrt(delta**2 + eps) - math.sqrt(eps)
    thresholds = xp.asarray((0.5, 1.0, 2.0, 4.0), dtype=delta.dtype)
    sigmoid = lambda value: xp.exp(-xp.logaddexp(0.0, -value))
    floor = sigmoid(-thresholds / temperature)
    error = (
        sigmoid((smooth_absolute[..., None] - thresholds) / temperature) - floor
    ) / (1.0 - floor)
    error = xp.clip(error, 0.0, 1.0)
    expanded_contacts = contacts.reshape(expanded_shape)
    count = expanded_contacts.sum(axis=-1)
    profile = xp.where(expanded_contacts[..., None], error, 0.0).sum(axis=-2)
    profile /= xp.maximum(count, 1)[..., None]
    active = count > 0
    profile = xp.where(active[..., None], profile, 0.0)
    return (
        profile.reshape(profile.shape[:-2] + (length, 4, 4)),
        active.reshape(active.shape[:-1] + (length, 4)),
    )


def lddt_proxy_profile(coordinates, reference, *, mask=None, temperature=0.1,
                       cutoff=15.0, array_module=np):
    """Return the mean four-threshold per-residue error and support mask."""
    threshold_profile, active = lddt_proxy_threshold_profile(
        coordinates, reference, mask=mask, temperature=temperature,
        cutoff=cutoff, array_module=array_module,
    )
    return threshold_profile.mean(axis=-1), active


def expected_plddt_proxy(samples, reference, *, temperature=0.1, chunk_size=8):
    """Expected error proxy from saved samples, using bounded CPU memory."""
    samples = np.asarray(samples)
    if len(samples) < 2 or chunk_size < 1:
        raise ValueError("Need at least two samples and a positive chunk_size")
    total = np.zeros(len(reference), dtype=float)
    active = None
    for start in range(0, len(samples), chunk_size):
        profile, valid = lddt_proxy_profile(samples[start:start + chunk_size], reference,
                                           temperature=temperature)
        total += profile.sum(axis=0)
        active = valid[0]
    return np.where(active, total / len(samples), np.nan)
