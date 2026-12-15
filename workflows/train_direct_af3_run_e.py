"""Run E: direct AF3 MLP features and dense pair-conditioned OTD masks."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_transformer_run_d_geometry1 import RUN as BASE

RUN = replace(
    BASE,
    output_dir=Path("runs/direct_af3_run_e_h4_spatial16_geometry1_k24_e40_lr1e4_s0"),
    model=replace(BASE.model, architecture="direct_af3_otd", transformer_blocks=0,
                  graph_neighbors=0, local_graph_neighbors=0, long_range_graph_neighbors=0),
)

if __name__ == "__main__":
    train(RUN)
