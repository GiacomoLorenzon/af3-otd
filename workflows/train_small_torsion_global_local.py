"""Small-set ES experiment with fixed peptide chemistry and global/local OTD."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_small_controlled import configuration


TORSION_GLOBAL_LOCAL_RUN = replace(
    configuration('data/inference_200_30_50/manifest_af3.csv',geometry=0.0,seed=0),
    output_dir=Path('runs/small_torsion_global16_local8_es_e50_lr1e5_s0'),
)
TORSION_GLOBAL_LOCAL_RUN = replace(
    TORSION_GLOBAL_LOCAL_RUN,
    model=replace(TORSION_GLOBAL_LOCAL_RUN.model,
                  backbone_decoder='torsion',local_otd_latent_dim=8,max_torsion_delta=0.5),
)


if __name__ == '__main__':
    train(TORSION_GLOBAL_LOCAL_RUN)
