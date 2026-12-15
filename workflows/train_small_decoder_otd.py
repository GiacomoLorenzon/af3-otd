"""Decoder-channel OTD ablation: frozen structural baseline, global16/local8.

Same coordinate ES and geometry x10 as the attention-mask experiment.
Attention stays deterministic; only the new decoder and OTD flows train.
"""
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_deterministic_geometry10 import DETERMINISTIC_RUN

DECODER_RUN = replace(
    DETERMINISTIC_RUN,
    output_dir=Path('runs/small_rigid_decoder_otd_global16_local8_geometry10_e5_lr1e5_s0'),
    initial_checkpoint=Path('runs/small_rigid_convex_global16_local8_geometry10_s0/initial_local_params.msgpack'),
    epochs=5, training_samples=16, validation_samples=64,
    train_masks_only=True, freeze_warm_started_base=False, evaluate_test=False,
    model=replace(DETERMINISTIC_RUN.model, learned_attention_masks=True,
                  local_otd_latent_dim=8, decoder_otd_masks=True, mask_blend=1.0),
)

if __name__ == '__main__':
    train(DECODER_RUN)
