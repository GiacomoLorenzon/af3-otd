import numpy as np
import pytest

from af3_otd.geometry.confidence import backbone_pae_matrix, ca_lddt_error_profile
from af3_otd.io.protocol_evaluation import _energy_score, _variogram_score, _randomized_rank_pit


def test_pae_matches_independent_algorithm_29_with_directional_frames():
    reference = np.array([
        [[-1., 1., 0.], [0., 0., 0.], [1., 0., 0.], [2., .5, 0.]],
        [[2., 2., 0.], [3., 1., 0.], [4., 1., 0.], [5., 1.5, 0.]],
        [[5., 1., 1.], [6., 1., 0.], [7., 1., 0.], [8., 1.5, 0.]],
    ])
    truth = reference.copy()
    truth[1] = (truth[1] - truth[1, 1]) @ np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]]) + [4, 2, 1]

    def local(point, atoms):
        n, ca, c = atoms[:3]
        w1, w2 = (n-ca)/np.linalg.norm(n-ca), (c-ca)/np.linalg.norm(c-ca)
        e1, e2 = (w1+w2)/np.linalg.norm(w1+w2), (w2-w1)/np.linalg.norm(w2-w1)
        return np.array([np.dot(point-ca, e1), np.dot(point-ca, e2), np.dot(point-ca, np.cross(e1, e2))])

    expected = np.array([[np.linalg.norm(local(truth[j, 1], truth[i]) - local(reference[j, 1], reference[i]))
                          for j in range(3)] for i in range(3)])
    actual, _ = backbone_pae_matrix(truth, reference)
    assert not np.allclose(expected, expected.T)
    np.testing.assert_allclose(actual, expected, atol=1e-6)
    moved = truth @ np.array([[0, 0, 1], [1, 0, 0], [0, 1, 0]]) + [8, 3, -2]
    np.testing.assert_allclose(backbone_pae_matrix(moved, reference)[0], actual, atol=1e-6)


def test_energy_uses_all_pairs_and_is_invariant_to_member_order():
    x = np.array([[0., 0.], [1., 1.], [-3., 2.], [4., 0.]])
    y = np.array([.5, 2.])
    expected = (np.linalg.norm(x-y, axis=1).mean() - .5*np.mean(
        [np.linalg.norm(a-b) for i,a in enumerate(x) for j,b in enumerate(x) if i != j])) / np.sqrt(2)
    assert _energy_score(x, y) == pytest.approx(expected)
    assert _energy_score(x[[0, 2, 1, 3]], y) == pytest.approx(expected)


def test_variogram_uses_shared_comparisons_and_fair_ensemble_correction():
    x = np.array([[0., 1.], [0., 4.], [0., 9.]])
    y = np.array([0., 4.])
    increment = np.array([1., 2., 3.])
    expected = (2-increment.mean())**2 - increment.var(ddof=1)/3
    score = _variogram_score(x, y, np.random.default_rng(0), indices=(np.array([0]), np.array([1])))
    assert score == pytest.approx(expected)


def test_randomized_pit_is_uniform_for_completely_tied_observations():
    values = np.zeros((4, 10000))
    pit = _randomized_rank_pit(values, np.zeros(10000), np.random.default_rng(0))
    assert abs(pit.mean()-.5) < .02
    assert np.mean(pit < .1) == pytest.approx(.1, abs=.02)


def test_cpu_evaluation_preserves_truth_contact_lddt(tmp_path, monkeypatch):
    from af3_otd.geometry import evaluation
    prediction = np.array([[0., 0., 0.], [14., 0., 0.], [0., 5., 0.], [2., 2., 2.]])
    samples = np.stack([prediction.copy(), prediction.copy()])
    samples[1, 1, 0] += 2
    (tmp_path/'manifest.csv').write_text('protein_id\nx\n')
    (tmp_path/'samples').mkdir()
    np.savez(tmp_path/'samples'/'00_x.npz', coordinate_samples=samples, x_pred=prediction, x_true=prediction)
    monkeypatch.setattr(evaluation, '_af3_confidence', lambda *args: (np.array([80., 85., 90., 95.]), np.ones((4, 4))))
    monkeypatch.setattr(evaluation, 'point_prediction_summaries', lambda *args, **kw: (np.full(4, -999.), np.ones((4, 4))))
    _, rows = evaluation.evaluate_run(tmp_path, backend='cpu', save=False)
    values, valid = ca_lddt_error_profile(prediction, samples)
    assert rows[0]['otd_lddt_prediction_mean'] == pytest.approx(values.mean(axis=0)[valid.all(axis=0)].mean())


def test_notebook_calibration_and_profiles_use_same_ca_observable(tmp_path, monkeypatch):
    from af3_otd.io.notebooks import observable_calibration
    from af3_otd.io.plotting import _lddt_signals
    from af3_otd.geometry import evaluation
    ca = np.array([[0.,0.,0.], [14.,0.,0.], [0.,5.,0.], [2.,2.,2.]])
    backbone = ca[:,None] + np.array([[-1.,1.,0.], [0.,0.,0.], [1.,0.,0.], [2.,.5,0.]])
    samples = np.stack([backbone.copy(),backbone.copy()])
    samples[1,1,:,0] += 2
    path = tmp_path/'00_x.npz'
    np.savez(path,coordinate_samples=samples[:,:,1],x_pred=ca,x_true=ca,
             backbone_samples=samples,backbone_pred=backbone,backbone_true=backbone,
             backbone_atom_mask=np.ones((4,4),bool))
    calibration = observable_calibration([path],num_samples=2)
    assert calibration['lddt_error']['unit_count'] == 4  # CA, not 4x4 backbone atoms
    monkeypatch.setattr(evaluation,'_af3_confidence',lambda *args:(np.full(4,90.),np.ones((4,4))))
    _, estimate, _, valid = _lddt_signals(path,{'protein_id':'x'},num_samples=2)
    expected, _ = ca_lddt_error_profile(ca,samples[:,:,1])
    np.testing.assert_allclose(estimate[valid],expected.mean(axis=0)[valid])
