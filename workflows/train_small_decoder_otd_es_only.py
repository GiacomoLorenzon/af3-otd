"""Joint random-init decoder/flow training with coordinate Energy Score only."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_small_decoder_otd_joint import JOINT_RUN


ES_ONLY_RUN = replace(
    JOINT_RUN,
    output_dir=Path('runs/small_rigid_decoder_otd_joint_global16_local8_esonly_e20_lr1e5_s0'),
    lambda_coordinate_score=1.0,
    lambda_full_kernel=0.0,
    lambda_local_distance=0.0,
    lambda_pair_frame=0.0,
    lambda_backbone_geometry=0.0,
    lambda_kinetic=0.0,
    lambda_peptide_geometry=0.0,
)


if __name__ == '__main__':
    train(ES_ONLY_RUN)
