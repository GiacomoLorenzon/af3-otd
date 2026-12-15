"""Historical pair-CNN OTD setup, replacing its confidence losses with coordinate ES."""
import json
from dataclasses import fields, replace
from pathlib import Path

from af3_otd.training.run import ModelConfig, train
from workflows.train_small_decoder_otd_es_only import ES_ONLY_RUN

REFERENCE = Path('runs/backbone_ncco_paircorr_d64_jointlddt1_jointpae0p1_macropaecrps0p25_h1024_z64_f256x2_pc32x3_d4_k24_e40_lr1e4_s0')
saved = json.loads((REFERENCE / 'training_config.json').read_text())
model = ModelConfig(**{field.name: saved[field.name] for field in fields(ModelConfig)
                       if field.name in saved})

MATCHED_RUN = replace(
    ES_ONLY_RUN,
    output_dir=Path('runs/legacy_paircorr_d64_matched_esonly_h1024_z64_k24_e40_lr1e4_s0'),
    manifest=REFERENCE / 'manifest.csv',
    model=model,
    epochs=saved['epochs'], learning_rate=saved['learning_rate'],
    learning_rate_decay_epochs=tuple(saved['learning_rate_decay_epochs']),
    learning_rate_decay=saved['learning_rate_decay'], learning_rate_decay_factors=(),
    training_samples=saved['training_samples'], validation_samples=saved['validation_samples'],
    evaluation_samples=saved['evaluation_samples'], seed=saved['seed'],
    pad_to=saved['pad_to'], padding_buckets=(), excluded_training_ids=(),
    initial_checkpoint=None, train_masks_only=False, freeze_warm_started_base=False,
    evaluate_test=False,
)

if __name__ == '__main__':
    train(MATCHED_RUN)
