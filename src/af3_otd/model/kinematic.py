"""AF3-anchored internal-coordinate decoder with fixed local chemistry.

Only phi/psi torsions change on connected peptide segments. Bond lengths,
valence angles and peptide omega are inherited from AF3. Segment poses are
free; sequence gaps and missing backbone atoms start new segments.
"""
import math
import jax
import jax.numpy as jnp

from af3_otd.geometry.frames import backbone_frames
from .core import _rotation_matrix


def _unit(values):
    # max before sqrt gives finite derivatives even for padded zero vectors.
    return values / jnp.sqrt(jnp.maximum(jnp.sum(values**2, axis=-1, keepdims=True), 1e-12))


def _basis(a, b, c):
    u = _unit(c-b)
    direction = b-a
    v = _unit(direction-jnp.sum(direction*u, axis=-1, keepdims=True)*u)
    return jnp.stack((u,v,jnp.cross(u,v)), axis=-1)


def _place(reference_triple, reference_atom, triple, torsion_delta):
    """Place an atom preserving its reference bond length and valence angle."""
    a,b,c = reference_triple
    basis = _basis(a,b,c)
    local = jnp.einsum('...ca,...c->...a',basis,reference_atom-c,precision=jax.lax.Precision.HIGHEST)
    x,y,z = local[...,0],local[...,1],local[...,2]
    cosine,sine = jnp.cos(torsion_delta),jnp.sin(torsion_delta)
    rotated = jnp.stack((x,y*cosine-z*sine,y*sine+z*cosine),axis=-1)
    return triple[2]+jnp.einsum('...ca,...a->...c',_basis(*triple),rotated,precision=jax.lax.Precision.HIGHEST)


def decode_torsion_backbone(reference, atom_mask, residue_mask, components, *, links=None, max_torsion_delta=0.5):
    """Decode [B,L,8]: phi/psi updates plus a six-component segment root pose.

    Reference geometry and topology are prediction-only inputs. Oxygen follows
    the outgoing peptide plane, rather than a rigid N-CA-C residue transform.
    This preserves carbonyl geometry when psi changes.
    """
    if components.shape != reference.shape[:2]+(8,):
        raise ValueError('Internal-coordinate decoder expects [B,L,8] components')
    if not math.isfinite(max_torsion_delta) or max_torsion_delta <= 0:
        raise ValueError('max_torsion_delta must be finite and positive')
    frames, valid = backbone_frames(reference,atom_mask,1e-8,jnp)
    valid = valid & residue_mask
    cn = jnp.linalg.norm(reference[:,:-1,2]-reference[:,1:,0],axis=-1)
    predicted_links = valid[:,:-1] & valid[:,1:] & (cn<2.5) & (cn>0.5)
    if links is not None:
        predicted_links = predicted_links & links
    connected = jnp.concatenate((jnp.zeros_like(valid[:,:1]),predicted_links),axis=1)
    # Bounded angular changes prevent unbounded periodic updates. All decoder
    # geometry constraints hold at any update magnitude, not just near zero.
    angles = max_torsion_delta*jnp.tanh(components[...,:2])
    pose = components[...,2:]
    translation = jnp.einsum('blij,blj->bli',frames,pose[...,:3],precision=jax.lax.Precision.HIGHEST)
    # TensorFloat matrix products can distort bond lengths by millangstroms;
    # keep these small geometric transforms at full float32 precision on GPU.
    rotation = jnp.matmul(jnp.matmul(frames,_rotation_matrix(pose[...,3:]),
        precision=jax.lax.Precision.HIGHEST),jnp.swapaxes(frames,-1,-2),
        precision=jax.lax.Precision.HIGHEST)
    roots = reference[...,1:2,:]+translation[...,None,:]+jnp.einsum(
        'blij,blaj->blai',rotation,reference-reference[...,1:2,:],precision=jax.lax.Precision.HIGHEST)
    previous_reference = jnp.concatenate((reference[:,:1],reference[:,:-1]),axis=1)
    previous_psi = jnp.concatenate((jnp.zeros_like(angles[:,:1,1]),angles[:,:-1,1]),axis=1)

    def step(previous, inputs):
        ref, prev_ref, root, phi, psi_prev, linked = inputs
        n = _place((prev_ref[:,0],prev_ref[:,1],prev_ref[:,2]),ref[:,0],
                   (previous[:,0],previous[:,1],previous[:,2]),psi_prev)
        ca = _place((prev_ref[:,1],prev_ref[:,2],ref[:,0]),ref[:,1],
                    (previous[:,1],previous[:,2],n),jnp.zeros_like(phi))
        c = _place((prev_ref[:,2],ref[:,0],ref[:,1]),ref[:,2],
                   (previous[:,2],n,ca),phi)
        atoms = jnp.stack((n,ca,c),axis=-2)
        atoms = jnp.where(linked[:,None,None],atoms,root[:,:3])
        return atoms,atoms

    scan_inputs = tuple(jnp.swapaxes(x,0,1) for x in (
        reference,previous_reference,roots,angles[...,0],previous_psi,connected))
    _, atoms = jax.lax.scan(step,reference[:,0,:3],scan_inputs)
    atoms = jnp.swapaxes(atoms,0,1)
    # At chain ends the AF3 terminal oxygen torsion is inherited directly.
    next_ref_n = jnp.concatenate((reference[:,1:,0],reference[:,-1:,0]),axis=1)
    next_n = jnp.concatenate((atoms[:,1:,0],atoms[:,-1:,0]),axis=1)
    outgoing = jnp.concatenate((predicted_links,jnp.zeros_like(valid[:,:1])),axis=1)
    a_ref = jnp.where(outgoing[...,None],next_ref_n,reference[...,0,:])
    a = jnp.where(outgoing[...,None],next_n,atoms[...,0,:])
    oxygen = _place((a_ref,reference[...,1,:],reference[...,2,:]),reference[...,3,:],
                    (a,atoms[...,1,:],atoms[...,2,:]),jnp.zeros_like(angles[...,0]))
    result = jnp.concatenate((atoms,oxygen[...,None,:]),axis=-2)
    active = atom_mask & residue_mask[...,None] & valid[...,None]
    return jnp.where(active[...,None],result,reference)
