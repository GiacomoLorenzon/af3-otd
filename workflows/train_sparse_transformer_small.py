"""Train sparse geometric OTD-attention on the small dataset split."""

from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import RUN, train


SMALL_SPARSE_TRANSFORMER_RUN = replace(
    RUN,
    output_dir=Path(
        "runs/sparse_geometric_transformer_otdattention_"
        "h128_e64_heads4_blocks4_z16_r15_n32_k16_"
        "hybridstructuralmehler_p510_e20_lr3e5_s0"
    ),
    model=replace(
        RUN.model,
        architecture="sparse_otd_transformer",
        transformer_blocks=4,
        attention_heads=4,
        flow_steps=4,
        spatial_cutoff=15.0,
        graph_neighbors=32,
    ),
    training_samples=16,
    validation_samples=64,
    evaluation_samples=64,
    lambda_kinetic=1e-3,
)


if __name__ == "__main__":
    train(SMALL_SPARSE_TRANSFORMER_RUN)
