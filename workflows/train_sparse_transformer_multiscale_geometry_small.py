"""Configuration D: multiscale sparse graph with stronger geometry loss."""

from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import RUN, train


MULTISCALE_GEOMETRY_SMALL_RUN = replace(
    RUN,
    output_dir=Path(
        "runs/sparse_geometric_transformer_otdattention_valuegate_"
        "h128_e64_heads4_blocks4_z16_multiscale24plus8_n32_k16_"
        "geometry75_kinetic1e5_clip5_p510_e20_lr1e4_s0"
    ),
    model=replace(
        RUN.model,
        architecture="sparse_otd_transformer",
        transformer_blocks=4,
        attention_heads=4,
        flow_steps=4,
        graph_neighbors=32,
        spatial_cutoff=15.0,
        local_graph_neighbors=24,
        long_range_graph_neighbors=8,
        long_range_selection="farthest_point",
        include_sequence_neighbours=True,
    ),
    training_samples=16,
    validation_samples=64,
    evaluation_samples=64,
    lambda_backbone_geometry=0.75,
    lambda_kinetic=1e-5,
    learning_rate=1e-4,
    gradient_clip_norm=5.0,
)


if __name__ == "__main__":
    train(MULTISCALE_GEOMETRY_SMALL_RUN)
