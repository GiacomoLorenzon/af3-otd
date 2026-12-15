"""Shared differentiable NumPy/JAX C-alpha frames, including termini."""

import math

def backbone_frames(backbone, atom_mask, eps, xp):
    """Orthonormal residue frames from N-CA-C coordinates; bases are columns."""
    backbone = xp.asarray(backbone)
    atom_mask = xp.asarray(atom_mask, dtype=bool)
    n, ca, c = (backbone[..., index, :] for index in range(3))
    x_raw = c - ca
    x = x_raw / xp.sqrt(xp.sum(x_raw**2, axis=-1, keepdims=True) + eps)
    n_raw = n - ca
    y_raw = n_raw - xp.sum(n_raw * x, axis=-1, keepdims=True) * x
    y = y_raw / xp.sqrt(xp.sum(y_raw**2, axis=-1, keepdims=True) + eps)
    z = xp.cross(x, y)
    z = z / xp.sqrt(xp.sum(z**2, axis=-1, keepdims=True) + eps)
    valid = (
        atom_mask[..., 0] & atom_mask[..., 1] & atom_mask[..., 2]
        & (xp.sum(x_raw**2, axis=-1) > eps)
        & (xp.sum(y_raw**2, axis=-1) > eps)
    )
    frames = xp.stack((x, y, z), axis=-1)
    return xp.where(valid[..., None, None], frames, 0), valid


def af3_backbone_frames(backbone, atom_mask, eps, xp):
    """Algorithm 29 AF3 PAE frames; bisector bases are stored as columns."""
    backbone = xp.asarray(backbone)
    atom_mask = xp.asarray(atom_mask, dtype=bool)
    n, ca, c = (backbone[..., index, :] for index in range(3))
    n_raw, c_raw = n - ca, c - ca
    # Put epsilon inside sqrt as well as in the denominator. ``maximum``
    # after sqrt keeps the forward value finite but does not prevent the
    # infinite derivative of sqrt at exactly zero (common on padded atoms),
    # which subsequently produces 0 * inf = NaN in the masked backward pass.
    n_norm = xp.sqrt(xp.sum(n_raw**2, axis=-1, keepdims=True) + eps)
    c_norm = xp.sqrt(xp.sum(c_raw**2, axis=-1, keepdims=True) + eps)
    w1 = n_raw / xp.maximum(n_norm, eps)
    w2 = c_raw / xp.maximum(c_norm, eps)
    e1_raw, e2_raw = w1 + w2, w2 - w1
    e1_norm = xp.sqrt(xp.sum(e1_raw**2, axis=-1, keepdims=True) + eps)
    e2_norm = xp.sqrt(xp.sum(e2_raw**2, axis=-1, keepdims=True) + eps)
    e1 = e1_raw / xp.maximum(e1_norm, eps)
    e2 = e2_raw / xp.maximum(e2_norm, eps)
    e3 = xp.cross(e1, e2)
    e3_norm = xp.sqrt(xp.sum(e3**2, axis=-1, keepdims=True) + eps)
    e3 = e3 / xp.maximum(e3_norm, eps)
    valid = (
        atom_mask[..., 0] & atom_mask[..., 1] & atom_mask[..., 2]
        & (xp.sum(n_raw**2, axis=-1) > eps)
        & (xp.sum(c_raw**2, axis=-1) > eps)
        & (xp.sum(e1_raw**2, axis=-1) > eps)
        & (xp.sum(e2_raw**2, axis=-1) > eps)
        & (xp.sum(e3**2, axis=-1) > eps)
        & (xp.abs(xp.sum(w1 * w2, axis=-1)) < math.cos(math.radians(25.0)))
    )
    frames = xp.stack((e1, e2, e3), axis=-1)
    return xp.where(valid[..., None, None], frames, 0), valid


def trace_frames(coordinates, mask, eps, xp, backbone_mask=None):
    """Shared NumPy/JAX frame convention, including one-sided termini."""
    length = coordinates.shape[-2]
    mask = xp.broadcast_to(xp.asarray(mask, dtype=bool), coordinates.shape[:-1])
    if length < 3:
        return (xp.zeros(coordinates.shape[:-1] + (3, 3), dtype=coordinates.dtype),
                xp.zeros_like(mask))
    index = xp.arange(length)
    def neighbour(offset):
        selected = xp.clip(index + offset, 0, length - 1)
        available = (index + offset >= 0) & (index + offset < length)
        return (xp.take(coordinates, selected, axis=-2),
                xp.take(mask, selected, axis=-1) & available)
    previous, has_previous = neighbour(-1)
    following, has_following = neighbour(1)
    previous_2, has_previous_2 = neighbour(-2)
    following_2, has_following_2 = neighbour(2)
    if backbone_mask is not None:
        edges = xp.broadcast_to(backbone_mask, mask.shape[:-1] + (length-1,))
        left = xp.concatenate([xp.zeros_like(mask[..., :1]), edges], axis=-1)
        right = xp.concatenate([edges, xp.zeros_like(mask[..., :1])], axis=-1)
        has_previous = has_previous & left
        has_following = has_following & right
        has_previous_2 = has_previous_2 & has_previous & xp.take(left, xp.clip(index-1,0,length-1), axis=-1)
        has_following_2 = has_following_2 & has_following & xp.take(right, xp.clip(index+1,0,length-1), axis=-1)
    interior = has_previous & has_following
    forward_terminal = ~has_previous & has_following & has_following_2
    backward_terminal = has_previous & ~has_following & has_previous_2
    tangent_raw = xp.where(interior[..., None], following - previous,
        xp.where(has_following[..., None], following - coordinates, coordinates - previous))
    forward = xp.where(interior[..., None], following - coordinates,
        xp.where(has_following[..., None], following_2 - coordinates, coordinates - previous_2))
    tangent_squared = xp.sum(tangent_raw**2, axis=-1)
    tangent_norm = xp.sqrt(xp.maximum(tangent_squared, eps**2))
    tangent = tangent_raw / xp.maximum(tangent_norm[..., None], eps)
    normal_raw = forward - xp.sum(forward * tangent, axis=-1, keepdims=True) * tangent
    normal_squared = xp.sum(normal_raw**2, axis=-1)
    normal_norm = xp.sqrt(xp.maximum(normal_squared, eps**2))
    normal = normal_raw / xp.maximum(normal_norm[..., None], eps)
    binormal = xp.cross(tangent, normal)
    binormal_squared = xp.sum(binormal**2, axis=-1)
    binormal_norm = xp.sqrt(xp.maximum(binormal_squared, eps**2))
    binormal = binormal / xp.maximum(binormal_norm[..., None], eps)
    valid = (mask & (interior | forward_terminal | backward_terminal)
             & xp.isfinite(coordinates).all(axis=-1)
             & xp.isfinite(tangent_raw).all(axis=-1) & xp.isfinite(forward).all(axis=-1)
             & (tangent_norm > eps) & (normal_norm > eps) & (binormal_norm > eps))
    basis = xp.stack((tangent, normal, binormal), axis=-1)
    return xp.where(valid[..., None, None], basis, 0), valid

