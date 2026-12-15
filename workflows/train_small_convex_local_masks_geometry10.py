"""Global16/local8 OTD curriculum; geometry x10 and structural base frozen.

Each stage has its own persisted alpha and optimizer. Test remains untouched.
"""
import csv
import argparse
import json
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_deterministic_geometry10 import DETERMINISTIC_RUN

ROOT = Path('runs/small_rigid_convex_global16_local8_geometry10_s0')


def configurations():
    checkpoint = ROOT / 'initial_local_params.msgpack'
    for index in range(11):
        config = replace(
            DETERMINISTIC_RUN,
            output_dir=ROOT / f'alpha_{index:02d}',
            initial_checkpoint=checkpoint,
            epochs=1 if index == 0 else 5,
            training_samples=16, validation_samples=64,
            train_masks_only=True, freeze_warm_started_base=False,
            evaluate_test=False,
            model=replace(DETERMINISTIC_RUN.model,
                          learned_attention_masks=True, local_otd_latent_dim=8,
                          mask_blend=index / 10),
        )
        yield config
        checkpoint = config.output_dir / 'best_validation_params.msgpack'


def prepare_checkpoint():
    """Preserve baseline weights; add local flows and zero local mask columns."""
    import jax
    import jax.numpy as jnp
    from flax import serialization
    from af3_otd.training.run import _initialise, _load, _padding_for
    config = next(configurations())
    destination = config.initial_checkpoint
    if destination.exists():
        return
    rows = list(csv.DictReader(DETERMINISTIC_RUN.manifest.open()))
    row = next(row for row in rows if row['split'] == 'train')
    fresh = _initialise(config.model, _load(row, _padding_for(row, config)),
                        jax.random.PRNGKey(config.seed))
    baseline = serialization.msgpack_restore(
        (DETERMINISTIC_RUN.output_dir / 'best_validation_params.msgpack').read_bytes())
    # The additional source/neighbour local channels follow all old mask inputs.
    for block in baseline['blocks'].values():
        weight = jnp.asarray(block['mask_hidden']['weight'])
        block['mask_hidden']['weight'] = jnp.pad(weight, ((0, 16), (0, 0)))
    baseline['local_attention_otd'] = serialization.to_state_dict(fresh['local_attention_otd'])
    baseline['stochastic_output'] = serialization.to_state_dict(fresh['stochastic_output'])
    restored = serialization.from_state_dict(fresh, baseline)
    assert [x.shape for x in jax.tree.leaves(restored)] == [x.shape for x in jax.tree.leaves(fresh)]
    ROOT.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(serialization.to_bytes(restored))
    print('Prepared compatible global16/local8 checkpoint', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--continue-to-one', action='store_true',
                        help='Reuse completed stages and reach alpha=1; checks are diagnostic only.')
    args = parser.parse_args()
    prepare_checkpoint()
    baseline = None
    for config in configurations():
        completed = (config.output_dir / 'best_validation.json').exists() and (
            config.output_dir / 'train_log.csv').exists()
        if completed:
            completed_rows = list(csv.DictReader((config.output_dir / 'train_log.csv').open()))
            completed = bool(completed_rows) and int(completed_rows[-1]['epoch']) >= config.epochs
        if not (args.continue_to_one and completed):
            train(config)
        best = json.loads((config.output_dir / 'best_validation.json').read_text())
        rows = list(csv.DictReader((config.output_dir / 'train_log.csv').open()))
        selected = next(row for row in rows if int(row['epoch']) == best['epoch'])
        if baseline is None:
            baseline = selected
        # Development stopping tolerances, relative to the frozen deterministic head.
        limits = {
            'validation_coordinate_es_global_accuracy':
                float(baseline['validation_coordinate_es_global_accuracy']) * 1.01,
            'validation_backbone_geometry_mae':
                float(baseline['validation_backbone_geometry_mae']) + 0.005,
            'validation_peptide_cn_sample_mae':
                float(baseline['validation_peptide_cn_sample_mae']) + 0.005,
        }
        failed = {name: float(selected[name]) for name, limit in limits.items()
                  if float(selected[name]) > limit}
        status = {'alpha': config.model.mask_blend, 'limits': limits,
                  'failed': failed, 'accepted': not failed,
                  'diagnostic_only': args.continue_to_one}
        (config.output_dir / 'curriculum_check.json').write_text(
            json.dumps(status, indent=2) + '\n')
        print(status, flush=True)
        if failed and not args.continue_to_one:
            print('Curriculum stopped: validation degradation; retain preceding stage.', flush=True)
            break
