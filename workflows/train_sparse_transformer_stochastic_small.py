"""Train the stronger-stochasticity sparse OTD Transformer on the small split."""

from dataclasses import replace
from pathlib import Path

from train_sparse_transformer_small import SMALL_SPARSE_TRANSFORMER_RUN
from af3_otd.training.run import train


STRONG_STOCHASTIC_SMALL_RUN = replace(
    SMALL_SPARSE_TRANSFORMER_RUN,
    output_dir=Path(
        "runs/sparse_geometric_transformer_otdattention_valuegate_"
        "h128_e64_heads4_blocks4_z16_r15_n32_k16_"
        "kinetic1e5_p510_e20_lr1e4_s0"
    ),
    learning_rate=1e-4,
    lambda_kinetic=1e-5,
)


if __name__ == "__main__":
    train(STRONG_STOCHASTIC_SMALL_RUN)
