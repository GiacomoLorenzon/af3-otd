"""E1 with signed regional mixing and spatial relative-displacement ES."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_direct_af3_run_e1 import RUN as BASE

RUN = replace(
    BASE,
    output_dir=Path("runs/direct_af3_signed_relative20_geometry1_k24_e40_lr1e4_s0"),
    model=replace(BASE.model, signed_regional=True),
    coordinate_es_relative_weight=0.20,
    coordinate_es_marginal_weight=0.16,
    coordinate_es_intermediate_weight=0.16,
    coordinate_es_spatial_weight=0.24,
    coordinate_es_global_weight=0.24,
)

if __name__ == "__main__":
    train(RUN)
