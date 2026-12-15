"""E2: L2 regional weights and residue-specific rigid motion scales."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_direct_af3_run_e import RUN as BASE

RUN = replace(
    BASE,
    output_dir=Path("runs/direct_af3_run_e2_h4_spatial16_geometry1_k24_e40_lr1e4_s0"),
    model=replace(BASE.model, calibrated_otd=True),
)

if __name__ == "__main__":
    train(RUN)
