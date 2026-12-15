"""Run D with unit-weight backbone geometry MAE."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_transformer_run_d import RUN as BASE


RUN = replace(
    BASE,
    output_dir=Path("runs/transformer_run_d_h4_spatial16_es_geometry1_k24_e40_lr1e4_s0"),
    lambda_backbone_geometry=1.0,
)

if __name__ == "__main__":
    train(RUN)
