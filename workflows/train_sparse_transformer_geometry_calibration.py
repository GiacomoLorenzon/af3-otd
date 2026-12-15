"""Controlled geometry/calibration experiment on the unchanged large split.

PAE and lDDT remain evaluation diagnostics. The extra peptide penalty acts on individual samples, in units of 10 Angstrom like the existing
geometry loss. Compare with configuration D on identical held-out proteins.
"""
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
try:
    from workflows.train_sparse_transformer_multiscale_geometry_large import (
        MULTISCALE_GEOMETRY_LARGE_RUN,
    )
except ModuleNotFoundError:
    from train_sparse_transformer_multiscale_geometry_large import (
        MULTISCALE_GEOMETRY_LARGE_RUN,
    )

GEOMETRY_CALIBRATION_RUN = replace(
    MULTISCALE_GEOMETRY_LARGE_RUN,
    output_dir=Path(str(MULTISCALE_GEOMETRY_LARGE_RUN.output_dir) + "_peptide2"),
    lambda_peptide_geometry=2.0,
)

if __name__ == "__main__":
    train(GEOMETRY_CALIBRATION_RUN)
