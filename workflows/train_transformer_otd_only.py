"""Matched ES budget with a deterministic transformer and one masked decoder."""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_legacy_matched_es_only import MATCHED_RUN
from workflows.train_small_decoder_otd_es_only import ES_ONLY_RUN


RUN = replace(
    MATCHED_RUN,
    output_dir=Path("runs/transformer_otd_only_g16_l8_es_k24_e40_lr1e4_s0"),
    model=replace(ES_ONLY_RUN.model, decoder_only_otd=True),
)

if __name__ == "__main__":
    train(RUN)
