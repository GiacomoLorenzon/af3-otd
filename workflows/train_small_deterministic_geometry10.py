"""Deterministic rigid-residue correction baseline; point ES plus geometry x10."""
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_controlled import configuration

DETERMINISTIC_RUN = configuration('data/inference_200_30_50/manifest_af3.csv', geometry=10.0, seed=0)
DETERMINISTIC_RUN = replace(
    DETERMINISTIC_RUN,
    output_dir=Path('runs/small_rigid_no_masks_es_geometry10_k1_e50_lr1e5_s0'),
    training_samples=1, validation_samples=1, learning_rate=1e-5,
    model=replace(DETERMINISTIC_RUN.model, backbone_decoder='rigid',
                  learned_attention_masks=False, local_otd_latent_dim=0),
)
if __name__ == '__main__':
    train(DETERMINISTIC_RUN)
