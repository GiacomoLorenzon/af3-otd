"""Train masks/flow and structural head jointly from the deterministic baseline.

Noise reaches coordinates exclusively through attention masks. All structural
weights are restored from epoch 49; optimizer state starts fresh.
"""
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_deterministic_geometry10 import DETERMINISTIC_RUN

WARM_MASKS_RUN = replace(
    DETERMINISTIC_RUN,
    output_dir=Path('runs/small_rigid_warm_masks_es_geometry10_k16_e50_lr1e5_s0'),
    initial_checkpoint=DETERMINISTIC_RUN.output_dir / 'best_validation_params.msgpack',
    freeze_warm_started_base=False,
    training_samples=16,
    validation_samples=64,
    model=replace(DETERMINISTIC_RUN.model, learned_attention_masks=True),
)

if __name__ == '__main__':
    train(WARM_MASKS_RUN)
