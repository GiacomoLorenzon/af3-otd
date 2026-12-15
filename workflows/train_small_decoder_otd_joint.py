"""Train the structural predictor and hierarchical decoder OTD jointly from scratch."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_small_decoder_otd import DECODER_RUN


JOINT_RUN = replace(
    DECODER_RUN,
    output_dir=Path('runs/small_rigid_decoder_otd_joint_global16_local8_geometry10_e20_lr1e5_s0'),
    initial_checkpoint=None,
    epochs=20,
    train_masks_only=False,
    freeze_warm_started_base=False,
)


if __name__ == '__main__':
    train(JOINT_RUN)
