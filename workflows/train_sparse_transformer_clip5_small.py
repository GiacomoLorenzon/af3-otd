"""Ablate global gradient clipping at 5 on the strong sparse Transformer."""

from dataclasses import replace
from pathlib import Path

from train_sparse_transformer_stochastic_small import STRONG_STOCHASTIC_SMALL_RUN
from af3_otd.training.run import train


CLIP5_SMALL_RUN = replace(
    STRONG_STOCHASTIC_SMALL_RUN,
    output_dir=Path(
        "runs/sparse_geometric_transformer_otdattention_valuegate_"
        "h128_e64_heads4_blocks4_z16_r15_n32_k16_"
        "kinetic1e5_clip5_p510_e20_lr5e4_s0"
    ),
    gradient_clip_norm=5.0,
    learning_rate=5e-4,
)


if __name__ == "__main__":
    train(CLIP5_SMALL_RUN)
