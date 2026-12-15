"""Small development runs; validation selects weights and test stays untouched.

Use the chosen manifest's audit to interpret results. Change geometry strength alone;
do not compare objective values across different loss weights.
"""
import argparse
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import train
from workflows.train_sparse_transformer_noencoders_es_geometry import ES_GEOMETRY_RUN


def configuration(manifest, geometry=0.75, seed=0):
    return replace(
        ES_GEOMETRY_RUN,
        manifest=Path(manifest),
        output_dir=Path(f'runs/small_controlled_es_geometry{geometry:g}_s{seed}'),
        epochs=50,
        seed=seed,
        initial_checkpoint=None,
        evaluate_test=False,
        excluded_training_ids=(),
        lambda_backbone_geometry=geometry,
        training_probe_size=32,
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--geometry', type=float, choices=(0.0, 0.75, 3.0, 7.5), default=0.75)
    parser.add_argument('--seed', type=int, default=0)
    parser.add_argument('--show', action='store_true', help='Print configuration without training')
    args = parser.parse_args()
    config = configuration(args.manifest, args.geometry, args.seed)
    if args.show:
        print(config)
    else:
        train(config)
