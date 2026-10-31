import jax.numpy as jnp
import numpy as np

from af3_otd.losses import (
    MULTISCALE_WINDOWS,
    backbone_geometry_crps,
    backbone_pair_pae_crps,
    edge_residual_energy_score,
    joint_backbone_lddt_energy_score,
    joint_backbone_pae_energy_score,
    joint_pae_energy_score,
    joint_residual_energy_score,
    joint_soft_lddt_energy_score,
    pair_pae_crps,
    soft_lddt_crps,
)


def test_joint_backbone_lddt_scores_all_valid_ncco_atoms():
    ca = jnp.asarray([[0., 0., 0.], [3.8, .2, 0.], [7.5, .5, .2]])
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3))
    samples = samples.at[:, 1, 1, 0, 1].set(.4)
    samples = samples.at[:, 2, 2, 3, 2].set(-.3)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 2, 1].set(.2)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    score, metrics = joint_backbone_lddt_energy_score(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["joint_soft_lddt_es_accuracy"]
        - .5 * metrics["joint_soft_lddt_es_diversity"],
        atol=1e-6,
    )


def test_edge_residual_score_uses_sequence_and_reference_contact_families():
    reference = jnp.asarray([[
        [0., 0., 0.], [3.8, 0., 0.], [7.6, .2, 0.], [11.4, .4, 0.],
        [11.5, 4., 0.], [7.7, 4.1, 0.], [3.9, 4., 0.], [.1, 3.9, 0.],
    ]])
    samples = jnp.zeros((1, 3, 8, 3))
    samples = samples.at[:, 1, 2, 1].set(.4).at[:, 2, 6, 2].set(-.3)
    target = jnp.zeros((1, 8, 3)).at[:, 2, 1].set(.2)
    mask = jnp.ones((1, 8), dtype=bool)
    score, metrics = edge_residual_energy_score(
        samples, target, reference, mask,
        sequence_lags=(1, 3), contact_cutoff=5.0, contact_neighbours=2,
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["edge_residual_es_accuracy"]
        - .5 * metrics["edge_residual_es_diversity"],
        atol=1e-6,
    )
    for family in ("seq1", "seq3", "contact"):
        prefix = f"edge_residual_es_{family}"
        assert np.isfinite(metrics[prefix])
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - .5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )


def test_joint_score_uses_masked_full_field_and_off_diagonal_pairs():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [0., 0., 0.]]])
    samples = jnp.asarray([[[[1., 0., 0.], [0., 2., 0.], [0., 0., 3.], [99., 0., 0.]],
                            [[0., 1., 0.], [2., 0., 0.], [0., 1., 1.], [88., 0., 0.]],
                            [[-1., 0., 1.], [0., -2., 0.], [1., 0., 0.], [77., 0., 0.]]]])
    target = jnp.asarray([[[.5, 0., 0.], [0., 1., 0.], [0., 0., 1.], [55., 0., 0.]]])
    mask = jnp.asarray([[True, True, True, False]])
    score, terms = joint_residual_energy_score(samples, target, reference, mask)
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_residual_es_accuracy"] - .5 * terms["joint_residual_es_diversity"],
        atol=1e-6,
    )


def test_pae_crps_is_finite_for_geometry():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, _ = pair_pae_crps(samples, target, reference, jnp.ones((1, 4), dtype=bool))
    assert np.isfinite(score)


def test_joint_ca_pae_score_uses_complete_directional_matrix():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, terms = joint_pae_energy_score(
        samples, target, reference, jnp.ones((1, 4), dtype=bool)
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_pae_es_accuracy"] - .5 * terms["joint_pae_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(terms["pair_pae_crps"])
    np.testing.assert_allclose(
        terms["global_pae_crps"],
        terms["global_pae_crps_accuracy"]
        - .5 * terms["global_pae_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"pae_es_w{window_size}"
        np.testing.assert_allclose(
            terms[prefix],
            terms[f"{prefix}_accuracy"] - .5 * terms[f"{prefix}_diversity"],
            atol=1e-6,
        )
    assert np.isfinite(terms["pae_macro_rho"])


def test_soft_lddt_crps_has_unbiased_accuracy_diversity_decomposition():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, terms = soft_lddt_crps(
        samples, target, jnp.ones((1, 4), dtype=bool), reference,
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["soft_lddt_crps_accuracy"] - .5 * terms["soft_lddt_crps_diversity"],
        atol=1e-6,
    )


def test_joint_soft_lddt_score_uses_complete_masked_profile():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    mask = jnp.asarray([[True, True, True, False]])
    score, terms = joint_soft_lddt_energy_score(samples, target, mask, reference)
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_soft_lddt_es_accuracy"]
        - .5 * terms["joint_soft_lddt_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(terms["soft_lddt_crps"])
    np.testing.assert_allclose(
        terms["global_soft_lddt_crps"],
        terms["global_soft_lddt_crps_accuracy"]
        - .5 * terms["global_soft_lddt_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"soft_lddt_es_w{window_size}"
        np.testing.assert_allclose(
            terms[prefix],
            terms[f"{prefix}_accuracy"] - .5 * terms[f"{prefix}_diversity"],
            atol=1e-6,
        )
    assert np.isfinite(terms["soft_lddt_macro_rho"])


def test_joint_backbone_lddt_reports_proper_global_and_marginal_crps():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    _, terms = joint_backbone_lddt_energy_score(
        samples, target, reference, atom_mask
    )
    np.testing.assert_allclose(
        terms["global_soft_lddt_crps"],
        terms["global_soft_lddt_crps_accuracy"]
        - .5 * terms["global_soft_lddt_crps_diversity"],
        atol=1e-6,
    )
    np.testing.assert_allclose(
        terms["soft_lddt_crps"],
        terms["soft_lddt_crps_accuracy"]
        - .5 * terms["soft_lddt_crps_diversity"],
        atol=1e-6,
    )


def test_backbone_geometry_uses_link_and_atom_masks():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.6, 0., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3))
    samples = samples.at[:, :, 2].set(100.)
    target = jnp.zeros((1, 3, 4, 3))
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    links = jnp.asarray([[True, False]])
    score, metrics = backbone_geometry_crps(
        samples, target, reference, atom_mask, links
    )
    np.testing.assert_allclose(score, 0., atol=1e-7)
    np.testing.assert_allclose(metrics["peptide_cn_mae"], 0., atol=1e-7)
    np.testing.assert_allclose(metrics["ca_link_mae"], 0., atol=1e-7)


def test_exact_pae_macro_loss_is_finite_with_incomplete_atoms():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool).at[:, 2, 0].set(False)
    score, metrics = backbone_pair_pae_crps(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(score, metrics["pair_pae_crps_macro"])


def test_joint_pae_score_uses_complete_masked_directional_matrix():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool).at[:, 2, 0].set(False)
    score, metrics = joint_backbone_pae_energy_score(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["joint_pae_es_accuracy"] - .5 * metrics["joint_pae_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(metrics["pair_pae_crps_macro"])
    np.testing.assert_allclose(
        metrics["global_pae_crps"],
        metrics["global_pae_crps_accuracy"]
        - .5 * metrics["global_pae_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"pae_es_w{window_size}"
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - .5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )
    assert np.isfinite(metrics["pae_macro_rho"])
