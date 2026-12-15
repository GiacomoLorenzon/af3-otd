"""Fresh 60-epoch experiment using AF3 representations without input encoders.

AF3 single/pair channels stay 384/128. OTD attention, sparse neighbourhoods,
rigid residue decoder and the structural objective match the baseline.
"""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_sparse_transformer_multiscale_geometry_large import MULTISCALE_GEOMETRY_LARGE_RUN as BASE


NO_ENCODERS_RUN = replace(
    BASE,
    output_dir=Path('runs/sparse_transformer_noencoders_h384_e128_e60_lr1e3_5e4_1e4_s0'),
    model=replace(BASE.model, node_dim=384, edge_dim=128, encoder_layers=0,
                  af3_direct_features=True),
    epochs=60,
    learning_rate=1e-3,
    learning_rate_decay_epochs=(30, 45),
    learning_rate_decay_factors=(0.5, 0.2),
    training_probe_size=32,
    retain_training_state=True,
    lambda_peptide_geometry=0.0,
    initial_checkpoint=None,
)


if __name__ == '__main__':
    train(NO_ENCODERS_RUN)
