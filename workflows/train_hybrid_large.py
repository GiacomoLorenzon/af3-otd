"""Launch the hybrid structural-distribution experiment on the large split."""

from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import RUN, train


LARGE_RUN = replace(
    RUN,
    manifest=Path("data/inference_2048_128_256/manifest_af3.csv"),
    output_dir=Path(
        "runs/nodeedge_otd_spatialmultiscaleegnn_h128_e64_z16_r8_l4_n32_"
        "shells15_30_60_hybridstructuralmehler_"
        "coord35_kernel35_distance15_frame15_geometry15_"
        "gaugefixed_k24_n2048_v128_t256_p510_e20_lr3e5_s0"
    ),
)


if __name__ == "__main__":
    train(LARGE_RUN)
