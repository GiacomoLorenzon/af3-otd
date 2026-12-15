"""Long experiment: unchanged structural loss, earlier decay after validation plateau.

Fresh initialization avoids treating the old weights-only checkpoint as an
exact optimizer resume. The fixed training probe uses the validation sampling
protocol. PAE/lDDT remain diagnostics; checkpoint selection uses validation loss.
"""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
try:
    from workflows.train_sparse_transformer_multiscale_geometry_large import (
        MULTISCALE_GEOMETRY_LARGE_RUN as BASE,
    )
except ModuleNotFoundError:
    from train_sparse_transformer_multiscale_geometry_large import (
        MULTISCALE_GEOMETRY_LARGE_RUN as BASE,
    )

LONG_RUN = replace(
    BASE,
    output_dir=Path('runs/sparse_transformer_multiscale_geometry75_large_e200_lr1e4_decay150_180_s0'),
    epochs=200,
    learning_rate=1e-5,
    learning_rate_decay_epochs=(),
    training_probe_size=32,
    retain_training_state=True,
    lambda_peptide_geometry=0.0,
    initial_checkpoint=None,
)

if __name__ == '__main__':
    train(LONG_RUN)
