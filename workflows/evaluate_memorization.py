"""Evaluate emergent confidence on the memorized proteins (not held-out)."""
import argparse
import csv
import json
from dataclasses import replace
from pathlib import Path

from af3_otd.training.run import ModelConfig, _initialise, _load, _save_samples
from af3_otd.geometry.evaluation import evaluate_run
from workflows.train_sparse_transformer_multiscale_geometry_large import MULTISCALE_GEOMETRY_LARGE_RUN as BASE
import jax
from flax import serialization


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run_dir', type=Path)
    args = parser.parse_args()
    saved = json.loads((args.run_dir / 'training_config.json').read_text())
    config = replace(BASE, output_dir=args.run_dir,
                     manifest=args.run_dir / 'manifest.csv', pad_to=128,
                     padding_buckets=(), model=ModelConfig(**saved['model']))
    rows = list(csv.DictReader(config.manifest.open()))
    params = _initialise(config.model, _load(rows[0], 128), jax.random.PRNGKey(0))
    params = serialization.from_bytes(params, (args.run_dir / 'last_params.msgpack').read_bytes())
    _save_samples(params, rows, args.run_dir / 'samples_last',
                  jax.random.PRNGKey(173), 64, config)
    print('Saved 64 samples per memorized protein', flush=True)
    evaluate_run(args.run_dir, max_samples=64, backend='cpu',
                 sample_subdir='samples_last', output_suffix='last', save=True)
    print('Saved confidence comparison tables', flush=True)


if __name__ == '__main__':
    main()
