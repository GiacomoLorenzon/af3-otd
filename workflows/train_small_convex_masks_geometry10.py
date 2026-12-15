"""Linear convex coordinate curriculum; structural base stays frozen.

Each stage has its own persisted alpha and optimizer. Test remains untouched.
"""
import csv
import json
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_deterministic_geometry10 import DETERMINISTIC_RUN

ROOT = Path('runs/small_rigid_convex_masks_geometry10_s0')


def configurations():
    checkpoint = DETERMINISTIC_RUN.output_dir / 'best_validation_params.msgpack'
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
                          learned_attention_masks=True, mask_blend=index / 10),
        )
        yield config
        checkpoint = config.output_dir / 'best_validation_params.msgpack'


if __name__ == '__main__':
    baseline = None
    for config in configurations():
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
                  'failed': failed, 'accepted': not failed}
        (config.output_dir / 'curriculum_check.json').write_text(
            json.dumps(status, indent=2) + '\n')
        print(status, flush=True)
        if failed:
            print('Curriculum stopped: validation degradation; retain preceding stage.', flush=True)
            break
