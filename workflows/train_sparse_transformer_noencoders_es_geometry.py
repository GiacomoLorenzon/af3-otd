"""Fresh no-encoder run: multiscale coordinate ES plus backbone geometry only.

Use a constant 1e-5 learning rate for 50 epochs. Mehler scores remain
diagnostics; their loss weights and the kinetic penalty are zero.
"""

from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_sparse_transformer_noencoders import NO_ENCODERS_RUN


ES_GEOMETRY_RUN = replace(
    NO_ENCODERS_RUN,
    output_dir=Path(
        "runs/sparse_transformer_noencoders_h384_e128_es1_geometry75_e50_lr1e5_s0"
    ),
    epochs=50,
    learning_rate=1e-5,
    learning_rate_decay_epochs=(),
    learning_rate_decay_factors=(),
    lambda_coordinate_score=1.0,
    lambda_full_kernel=0.0,
    lambda_local_distance=0.0,
    lambda_pair_frame=0.0,
    lambda_backbone_geometry=0.75,
    lambda_kinetic=0.0,
    lambda_peptide_geometry=0.0,
    initial_checkpoint=None,
)


if __name__ == "__main__":
    train(ES_GEOMETRY_RUN)
