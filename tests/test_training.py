import jax
import jax.numpy as jnp
import numpy as np
import optax
from dataclasses import replace
from types import SimpleNamespace

import af3_otd.training.run as training_run
from af3_otd.training.run import _restore_training_state, _save_training_state


def test_learning_rate_levels_switch_at_exact_epoch_boundaries():
    config = replace(training_run.RUN, learning_rate=1e-3,
                     learning_rate_decay_epochs=(30, 45),
                     learning_rate_decay_factors=(0.5, 0.2))
    schedule = training_run._learning_rate_schedule(config, 2046)
    for epoch, expected in [(1, 1e-3), (30, 1e-3), (31, 5e-4),
                            (45, 5e-4), (46, 1e-4), (60, 1e-4)]:
        np.testing.assert_allclose(float(schedule((epoch - 1) * 2046)), expected, rtol=1e-6)


def test_training_state_round_trip_preserves_exact_resume_position(tmp_path):
    parameters = {"weight": jnp.arange(3, dtype=jnp.float32)}
    optimiser_state = optax.adam(1e-3).init(parameters)
    key = jax.random.PRNGKey(7)
    path = tmp_path / "training_state.msgpack"

    _save_training_state(
        path,
        parameters,
        optimiser_state,
        key,
        epoch=3,
        next_position=17,
        training=[{"total": 1.25}, {"total": 0.75}],
    )
    restored = _restore_training_state(path, parameters, optimiser_state)

    restored_parameters, _, restored_key, epoch, position, training = restored
    np.testing.assert_array_equal(restored_parameters["weight"], parameters["weight"])
    np.testing.assert_array_equal(restored_key, key)
    assert (epoch, position) == (3, 17)
    assert training == [{"total": 1.25}, {"total": 0.75}]
    assert not path.with_suffix(".msgpack.tmp").exists()


def test_padding_for_selects_smallest_bucket():
    config = SimpleNamespace(pad_to=510, padding_buckets=(128, 256, 384, 510))
    assert training_run._padding_for({"sequence": "A" * 129}, config) == 256
    assert training_run._padding_for({"sequence": "A" * 510}, config) == 510


def test_hybrid_objective_is_exact_weighted_sum(monkeypatch):
    length, count = 40, 3
    index = jnp.arange(length, dtype=jnp.float32)
    ca = jnp.stack((3.8 * index, jnp.sin(index / 4), jnp.cos(index / 5)), axis=-1)
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.],
    ])
    reference = ca[None, :, None, :] + offsets[None, None]
    target = jnp.zeros_like(reference).at[:, 20:, :, 1].set(.25)
    samples = jnp.stack((
        jnp.zeros_like(reference), target * .5, target * 1.5,
    ), axis=1)

    def fake_sample(*args, **kwargs):
        return samples, None, jnp.asarray(0.0)

    monkeypatch.setattr(training_run, "_sample", fake_sample)
    atom_mask = jnp.ones((1, length, 4), dtype=bool)
    batch = {
        "backbone_residual": target,
        "backbone_pred": reference,
        "backbone_atom_mask": atom_mask,
        "backbone_mask": jnp.ones((1, length - 1), dtype=bool),
        "residual": target[..., 1, :],
        "x_pred": reference[..., 1, :],
        "mask": jnp.ones((1, length), dtype=bool),
    }
    model = SimpleNamespace(backbone_atoms=4, structural_flow_steps=0)
    loss, metrics = training_run.objective(
        {}, batch, jax.random.PRNGKey(0), count, model,
    )
    expected = (
        metrics["weighted_coordinate_score"]
        + metrics["weighted_full_kernel"]
        + metrics["weighted_local_distance"]
        + metrics["weighted_pair_frame"]
        + metrics["weighted_backbone_geometry"]
        + metrics["weighted_kinetic"]
    )
    np.testing.assert_allclose(loss, expected, atol=1e-6)
    assert np.isfinite(float(loss))

    fast_loss, fast_metrics = training_run.objective(
        {}, batch, jax.random.PRNGKey(0), count, model,
        compute_diagnostic_scores=False,
    )
    np.testing.assert_allclose(fast_loss, loss, atol=1e-6)
    assert "joint_soft_lddt_es" not in fast_metrics
    assert "joint_pae_es" not in fast_metrics

    peptide_loss, peptide_metrics = training_run.objective(
        {}, batch, jax.random.PRNGKey(0), count, model,
        compute_diagnostic_scores=False, lambda_peptide_geometry=2.0,
    )
    np.testing.assert_allclose(
        peptide_loss - fast_loss,
        2.0 * peptide_metrics["peptide_cn_sample_mae"] / 10.0, atol=1e-6,
    )
    assert "joint_pae_es" not in peptide_metrics
    assert "joint_soft_lddt_es" not in peptide_metrics


def test_best_validation_checkpoint_ignores_regressions_and_survives_resume(tmp_path):
    save = training_run._save_best_validation
    first = {'epoch': 1, 'validation_scoring_objective': .5}
    save(tmp_path, {'weight': np.asarray([1.])}, [], first)
    checkpoint = tmp_path / 'best_validation_params.msgpack'
    initial = checkpoint.read_bytes()
    save(tmp_path, {'weight': np.asarray([2.])}, [first],
         {'epoch': 2, 'validation_scoring_objective': .6})
    assert checkpoint.read_bytes() == initial
    save(tmp_path, {'weight': np.asarray([3.])}, [first],
         {'epoch': 3, 'validation_scoring_objective': .4})
    assert checkpoint.read_bytes() != initial
    import json
    assert json.loads((tmp_path / 'best_validation.json').read_text())['epoch'] == 3
