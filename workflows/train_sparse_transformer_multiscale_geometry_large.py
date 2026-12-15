"""Train configuration D unchanged on the 2048/128/256 dataset."""

from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
try:
    from workflows.train_sparse_transformer_multiscale_geometry_small import (
        MULTISCALE_GEOMETRY_SMALL_RUN,
    )
except ModuleNotFoundError:  # Direct execution as workflows/<script>.py.
    from train_sparse_transformer_multiscale_geometry_small import (
        MULTISCALE_GEOMETRY_SMALL_RUN,
    )


MULTISCALE_GEOMETRY_LARGE_RUN = replace(
    MULTISCALE_GEOMETRY_SMALL_RUN,
    manifest=Path("data/inference_2048_128_256/manifest_af3.csv"),
    output_dir=Path(
        "runs/sparse_geometric_transformer_otdattention_valuegate_"
        "h128_e64_heads4_blocks4_z16_multiscale24plus8_n32_k16_"
        "geometry75_kinetic1e5_clip5_"
        "n2046_v128_t256_p510_e20_lr1e4_s0_clean_retry1"
    ),
    checkpoint_every=128,
    loader_workers=4,
    loader_prefetch=8,
    padding_buckets=(128, 256, 384, 510),
    excluded_training_ids=("7xab", "5r40"),
)


if __name__ == "__main__":
    train(MULTISCALE_GEOMETRY_LARGE_RUN)
