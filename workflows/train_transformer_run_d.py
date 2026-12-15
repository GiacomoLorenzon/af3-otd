"""Run D: four regional mask heads and AF3-neighbourhood coordinate ES."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_transformer_otd_only import RUN as BASE

RUN = replace(
    BASE,
    output_dir=Path("runs/transformer_run_d_h4_spatial16_es_k24_e40_lr1e4_s0"),
    model=replace(BASE.model, regional_heads=4),
    coordinate_es_marginal_weight=0.20,
    coordinate_es_intermediate_weight=0.20,
    coordinate_es_spatial_weight=0.30,
    coordinate_es_global_weight=0.30,
)

if __name__ == "__main__":
    train(RUN)
