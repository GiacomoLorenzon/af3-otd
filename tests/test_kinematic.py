import jax
import jax.numpy as jnp
import numpy as np

from af3_otd.model.kinematic import decode_torsion_backbone


def reference():
    # Five connected residues of a saved AF3 prediction (N, CA, C, O).
    return jnp.array([
        [[2.153,24.668,-11.110],[.864,24.042,-11.453],[1.025,22.533,-11.575],[1.928,22.077,-12.279]],
        [[.148,21.795,-10.929],[-.015,20.349,-11.031],[-1.391,20.027,-11.615],[-2.391,20.608,-11.201]],
        [[-1.443,19.092,-12.563],[-2.679,18.515,-13.081],[-2.456,17.037,-13.417],[-1.511,16.688,-14.125]],
        [[-3.338,16.163,-12.917],[-3.306,14.733,-13.205],[-4.717,14.212,-13.480],[-5.591,14.298,-12.619]],
        [[-4.940,13.637,-14.669],[-6.216,13.049,-15.100],[-6.125,11.527,-15.076],[-5.274,10.936,-15.737]],
    ])[None]


def decode(x, components, links=None):
    return decode_torsion_backbone(x,jnp.ones(x.shape[:-1],bool),
        jnp.ones(x.shape[:2],bool),components,links=links)


def distances(x):
    return np.linalg.norm(x[...,None,:,:]-x[...,:,None,:],axis=-1)


def test_zero_updates_reconstruct_reference():
    x=reference()
    np.testing.assert_allclose(decode(x,jnp.zeros((1,5,8))),x,atol=2e-5)


def test_large_updates_preserve_residue_triangles_and_complete_peptide_groups():
    x=reference()
    updates=jax.random.normal(jax.random.PRNGKey(0),(1,5,8))*3
    y=np.asarray(jax.jit(decode)(x,updates)); x=np.asarray(x)
    assert np.max(np.abs(y-x))>.5
    np.testing.assert_allclose(distances(y[...,:3,:]),distances(x[...,:3,:]),atol=2e-5)
    # All pair distances of CA_i/C_i/O_i/N_i+1/CA_i+1 must be preserved.
    # This tests omega, carbonyl planarity, bond lengths and bond angles
    # without reproducing the internal-coordinate construction.
    def peptide_group(v):
        return np.concatenate((v[:,:-1,1:],v[:,1:,:2]),axis=-2)
    np.testing.assert_allclose(distances(peptide_group(y)),distances(peptide_group(x)),atol=2e-5)


def test_sequence_break_starts_an_independent_segment():
    x=reference(); updates=jnp.zeros((1,5,8)).at[0,0,1].set(1)
    links=jnp.array([[True,False,True,True]])
    y=decode(x,updates,links)
    assert float(jnp.max(jnp.abs(y[:,:2]-x[:,:2])))>.1
    np.testing.assert_allclose(y[:,2:],x[:,2:],atol=2e-5)


def test_padded_gradients_are_finite_and_rotation_equivariant():
    x=jnp.pad(reference(),((0,0),(0,1),(0,0),(0,0)))
    mask=jnp.array([[True]*5+[False]])
    atoms=jnp.broadcast_to(mask[...,None],x.shape[:-1])
    updates=jax.random.normal(jax.random.PRNGKey(1),(1,6,8))*.2
    def sample(ref,c):return decode_torsion_backbone(ref,atoms,mask,c)
    y=sample(x,updates)
    rotation=jnp.array([[0.,0.,1.],[1.,0.,0.],[0.,1.,0.]])
    translation=jnp.array([2.,-3.,1.])
    moved=sample(x@rotation+translation,updates)
    np.testing.assert_allclose(np.asarray(moved)[:,:5],np.asarray(y@rotation+translation)[:,:5],atol=5e-5)
    grad=jax.grad(lambda c:jnp.sum(sample(x,c)*jax.random.normal(jax.random.PRNGKey(2),x.shape)))(updates)
    assert np.isfinite(np.asarray(grad)).all()
    assert float(jnp.linalg.norm(grad[:,:5,:2]))>1e-3
    np.testing.assert_array_equal(np.asarray(grad[:,5]),0)
