"""Unconditional OTD with signed regional mixing on the large clean split."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_direct_af3_signed_relative import RUN as BASE

RUN = replace(
    BASE,
    manifest=Path("data/inference_2048_128_256/manifest_af3.csv"),
    output_dir=Path("runs/direct_af3_signed_relative20_large_n2046_k24_e40_lr1e4_s0"),
    excluded_training_ids=("7xab", "5r40"),
    pad_to=510,
    padding_buckets=(128, 256, 384, 510),
    checkpoint_every=128,
    retain_training_state=True,
    evaluate_test=False,
)

if __name__ == "__main__":
    train(RUN)
