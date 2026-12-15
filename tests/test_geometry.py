import numpy as np
import pytest
import jax
import jax.numpy as jnp

from af3_otd.geometry.confidence import (
    af3_binned_pae,
    backbone_pae_matrix,
    ca_lddt_error_profile,
)
from af3_otd.geometry.evaluation import (
    _mean_backbone_lddt,
    _mean_backbone_pae,
    backbone_pae_error,
    otd_pae_ca_frame,
    pae_ca_frame_sample_errors,
)
from af3_otd.geometry.frames import af3_backbone_frames, backbone_frames, trace_frames
from af3_otd.io.notebooks import evaluate_k_stability


def test_ca_frames_are_valid_rotations_and_respect_padding():
    coordinates = np.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
                               [5., 4., 3.6], [0., 0., 0.]]])
    mask = np.asarray([[True, True, True, True, False]])
    frames, valid = trace_frames(coordinates, mask, 1e-8, np)
    assert valid[0, :4].all()
    assert not valid[0, 4]
    np.testing.assert_allclose(
        np.swapaxes(frames[0, :4], -1, -2) @ frames[0, :4],
        np.broadcast_to(np.eye(3), (4, 3, 3)), atol=1e-6,
    )


def test_exact_backbone_pae_uses_n_ca_c_frames():
    reference = np.asarray([
        [[-1., 1., 0.], [0., 0., 0.], [1., 0., 0.], [1.5, .5, 0.]],
        [[2., 2., 0.], [3., 1., 0.], [4., 1., 0.], [4.5, 1.5, 0.]],
    ])
    coordinates = reference.copy()
    coordinates[1, :, 2] += 1.0
    mask = np.ones((2, 4), dtype=bool)
    frames, valid = backbone_frames(reference, mask, 1e-8, np)
    assert valid.all() and np.isfinite(frames).all()
    pae, support = backbone_pae_matrix(coordinates, reference, atom_mask=mask)
    assert pae.shape == (2, 2)
    assert support[0, 1] and support[1, 0]
    assert pae[0, 1] > 0


def test_backbone_frames_match_af3_bisector_convention():
    backbone = np.asarray([[[-1., 1., 0.], [0., 0., 0.], [2., 0., 0.],
                            [2.5, .5, 0.]]])
    frames, valid = af3_backbone_frames(backbone, np.ones((1, 4), bool), 1e-8, np)
    assert valid[0]
    w1 = np.asarray([-1., 1., 0.]) / np.sqrt(2.)
    w2 = np.asarray([1., 0., 0.])
    expected_e1 = (w1 + w2) / np.linalg.norm(w1 + w2)
    expected_e2 = (w2 - w1) / np.linalg.norm(w2 - w1)
    np.testing.assert_allclose(frames[0, :, 0], expected_e1, atol=1e-7)
    np.testing.assert_allclose(frames[0, :, 1], expected_e2, atol=1e-7)


def test_af3_frames_have_finite_gradient_on_padded_backbone():
    backbone = jnp.asarray([[[-1., 1., 0.], [0., 0., 0.], [2., 0., 0.],
                             [2.5, .5, 0.]],
                            [[0., 0., 0.], [0., 0., 0.], [0., 0., 0.],
                             [0., 0., 0.]]])
    atom_mask = jnp.asarray([[True] * 4, [False] * 4])

    def frame_sum(values):
        frames, _ = af3_backbone_frames(values, atom_mask, 1e-8, jnp)
        return frames.sum()

    gradient = jax.grad(frame_sum)(backbone)
    assert np.isfinite(np.asarray(gradient)).all()


def test_ca_lddt_uses_truth_contacts_for_each_ensemble_member():
    prediction = np.asarray([[0., 0., 0.], [14., 0., 0.]])
    truths = np.asarray([
        [[0., 0., 0.], [14.4, 0., 0.]],
        [[0., 0., 0.], [15.1, 0., 0.]],
    ])
    error, active = ca_lddt_error_profile(prediction, truths)
    assert active[0].all()
    assert not active[1].any()  # second truth has no pair inside 15 A
    np.testing.assert_allclose(error[0], 0.0)  # 0.4 A is below every threshold


def test_af3_pae_binning_uses_half_angstrom_centres_and_caps_tail():
    values = np.asarray([0.0, 0.49, 0.5, 31.9, 100.0])
    np.testing.assert_allclose(
        af3_binned_pae(values), [0.25, 0.25, 0.75, 31.75, 31.75]
    )


def test_backbone_pae_error_exposes_support_for_summary_statistics():
    reference = np.asarray([
        [[-1., 1., 0.], [0., 0., 0.], [1., 0., 0.], [1.5, .5, 0.]],
        [[2., 2., 0.], [3., 1., 0.], [4., 1., 0.], [4.5, 1.5, 0.]],
        [[5., 1., 1.], [6., 1., 0.], [7., 1., 0.], [7.5, 1.5, 0.]],
    ])
    target = reference.copy()
    target[-1, :, 2] += 1.0
    mask = np.ones((3, 4), dtype=bool)
    mask[1, 0] = False  # residue 1 cannot define an N-CA-C frame

    error, support = backbone_pae_error(
        reference, target, mask, return_support=True
    )

    assert not support[1].any()
    assert support[0, 1] and support[2, 1]  # measured point only needs CA
    assert np.all(error[~support] == 0)
    assert support[0, 2] and support[2, 0]


def test_chunked_backbone_summaries_match_full_ensemble():
    reference = np.asarray([
        [[-1., 1., 0.], [0., 0., 0.], [1., 0., 0.], [1.5, .5, 0.]],
        [[2., 2., 0.], [3., 1., 0.], [4., 1., 0.], [4.5, 1.5, 0.]],
        [[5., 1., 1.], [6., 1., 0.], [7., 1., 0.], [7.5, 1.5, 0.]],
    ])
    samples = np.stack([reference + index * 0.03 for index in range(5)])
    samples[:, -1, :, 2] += np.arange(5)[:, None] * 0.1
    mask = np.ones((3, 4), dtype=bool)

    full_pae = backbone_pae_matrix(samples, reference, atom_mask=mask)[0].mean(0)
    np.testing.assert_allclose(
        _mean_backbone_pae(samples, reference, mask, chunk_size=2),
        full_pae,
        rtol=1e-6,
        atol=1e-7,
    )

    from af3_otd.geometry.confidence import backbone_lddt_error_profile
    full_profile, active = backbone_lddt_error_profile(
        samples, reference, atom_mask=mask
    )
    support = np.broadcast_to(active[0][None, ...], full_profile.shape)
    atom_count = np.maximum(active[0].sum(axis=-1), 1)
    expected = (
        np.where(support, full_profile, 0).sum(axis=-1)
        / atom_count[None]
    ).mean(0)
    np.testing.assert_allclose(
        _mean_backbone_lddt(
            samples, reference, mask, active[0], temperature=0.05,
            chunk_size=2,
        ),
        expected,
        rtol=1e-6,
        atol=1e-7,
    )


def test_ca_pae_is_directional_and_invariant_to_global_rigid_motion():
    reference = np.asarray([
        [0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.],
        [5., 4., 3.6], [7., 5., 4.],
    ])
    angle = 0.7
    rotation = np.asarray([
        [np.cos(angle), -np.sin(angle), 0.],
        [np.sin(angle), np.cos(angle), 0.],
        [0., 0., 1.],
    ])
    rigid = reference @ rotation.T + np.asarray([8., -3., 2.])
    samples = np.stack((rigid, rigid))
    np.testing.assert_allclose(
        otd_pae_ca_frame(samples, reference=reference), 0.0, atol=1e-6
    )

    deformed = reference.copy()
    deformed[-1] += np.asarray([0., 0., 2.])
    directional = pae_ca_frame_sample_errors(
        np.stack((deformed, deformed)), reference
    )
    assert directional.shape == (2, len(reference), len(reference))
    np.testing.assert_allclose(directional[0, 0, -1], 2.0, atol=1e-6)
    assert directional[0, 0, -1] != directional[0, -1, 0]


def test_k_stability_uses_nested_sample_counts_and_largest_reference(
    tmp_path, monkeypatch
):
    sample_dir = tmp_path / "samples"
    sample_dir.mkdir()
    np.savez(sample_dir / "00_test.npz", coordinate_samples=np.zeros((8, 3, 3)))
    calls = []

    def fake_evaluate(run_dir, *, max_samples, **kwargs):
        calls.append((run_dir, max_samples, kwargs))
        return ([{
            "metric": "otd_lddt",
            "pooled_rho": max_samples / 10,
            "normalized_pooled_rho": max_samples / 20,
            "macro_rho": max_samples / 40,
            "between_protein_rho": max_samples / 80,
        }], [])

    monkeypatch.setattr(
        "af3_otd.geometry.evaluation.evaluate_run", fake_evaluate
    )
    rows = evaluate_k_stability(
        tmp_path, sample_sizes=(2, 4, 8), backend="cpu", save=False
    )

    assert [call[1] for call in calls] == [2, 4, 8]
    assert all(call[2]["save"] is False for call in calls)
    assert rows[-1]["reference_K"] == 8
    assert rows[-1]["abs_delta_pooled_rho"] == 0
    assert rows[0]["abs_delta_pooled_rho"] == pytest.approx(0.6)


def test_k_stability_rejects_more_samples_than_saved(tmp_path):
    sample_dir = tmp_path / "samples"
    sample_dir.mkdir()
    np.savez(sample_dir / "00_test.npz", coordinate_samples=np.zeros((4, 3, 3)))
    with pytest.raises(ValueError, match="smallest ensemble"):
        evaluate_k_stability(tmp_path, sample_sizes=(2, 8), save=False)
