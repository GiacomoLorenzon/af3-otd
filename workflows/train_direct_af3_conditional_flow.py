"""Condition global and local OTD velocity on AF3 single and pair features."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_direct_af3_signed_relative import RUN as BASE

RUN = replace(
    BASE,
    output_dir=Path("runs/direct_af3_conditional_signed_relative20_geometry1_k24_e40_lr1e4_s0"),
    model=replace(BASE.model, conditional_flow=True),
)

if __name__ == "__main__":
    train(RUN)
