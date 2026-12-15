"""Memorization diagnostic, not an estimate of held-out calibration.

Uses eight TRAIN proteins, fresh parameters, baseline loss and architecture.
Evaluation reuses the training proteins with fixed masks and 64 members.
"""
from dataclasses import asdict
import argparse
import csv
import json
from pathlib import Path
import time

from af3_otd.training.run import (
    _batch, _initialise, _load, _write_csv, objective,
)
from workflows.train_sparse_transformer_multiscale_geometry_large import (
    MULTISCALE_GEOMETRY_LARGE_RUN as BASE,
)
import jax
import jax.numpy as jnp
import numpy as np
import optax
from flax import serialization


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--proteins', nargs='+', default=[
        '6kd6', '6l5h', '6lk7', '6m1b', '6m4c', '6rcd', '6le1', '6k5u',
    ])
    parser.add_argument('--steps', type=int, default=24000)
    parser.add_argument('--every', type=int, default=2000)
    args = parser.parse_args()
    if args.steps < 1 or args.every < 1:
        parser.error('steps and every must be positive')
    rows = list(csv.DictReader(BASE.manifest.open()))
    if len(set(args.proteins)) != len(args.proteins):
        parser.error('protein IDs must be unique')
    selected = [next(r for r in rows if r['protein_id'] == protein and r['split'] == 'train')
                for protein in args.proteins]
    if any(len(r['sequence']) > 128 for r in selected):
        parser.error('this diagnostic uses proteins of at most 128 residues')
    out = Path('runs') / f'overfit_subset{len(selected)}_baseline_s0_steps{args.steps}'
    out.mkdir(parents=True, exist_ok=False)
    _write_csv(out / 'manifest.csv', selected)
    (out / 'training_config.json').write_text(json.dumps({
        **asdict(BASE), 'diagnostic': 'small training subset memorization',
        'proteins': args.proteins, 'steps': args.steps, 'evaluate_every': args.every,
        'learning_rate_schedule': 'constant', 'weight_decay': 1e-5,
        'lambda_peptide_geometry': 0.0, 'evaluation_seed': 173,
    }, indent=2, default=str) + '\n')
    items = [_load(row, 128) for row in selected]
    batches = [_batch(item) for item in items]
    key, init_key = jax.random.split(jax.random.PRNGKey(BASE.seed))
    params = _initialise(BASE.model, items[0], init_key)
    optimiser = optax.chain(optax.clip_by_global_norm(BASE.gradient_clip_norm),
                            optax.adamw(BASE.learning_rate, weight_decay=1e-5))
    state = optimiser.init(params)

    def loss(p, batch, k, count, diagnostics):
        return objective(
            p, batch, k, count, BASE.model,
            coordinate_es_windows=BASE.coordinate_es_windows,
            coordinate_es_marginal_weight=BASE.coordinate_es_marginal_weight,
            coordinate_es_intermediate_weight=BASE.coordinate_es_intermediate_weight,
            coordinate_es_global_weight=BASE.coordinate_es_global_weight,
            mehler_coordinate_scales=BASE.mehler_coordinate_scales,
            structural_coordinate_scales=BASE.structural_coordinate_scales,
            lambda_coordinate_score=BASE.lambda_coordinate_score,
            lambda_full_kernel=BASE.lambda_full_kernel,
            lambda_local_distance=BASE.lambda_local_distance,
            lambda_pair_frame=BASE.lambda_pair_frame,
            lambda_backbone_geometry=BASE.lambda_backbone_geometry,
            lambda_kinetic=BASE.lambda_kinetic,
            compute_diagnostic_scores=diagnostics,
        )

    @jax.jit
    def step(p, state, batch, k):
        (value, _), gradient = jax.value_and_grad(
            lambda p: loss(p, batch, k, BASE.training_samples, False), has_aux=True,
        )(p)
        updates, state = optimiser.update(gradient, state, p)
        return optax.apply_updates(p, updates), state, value

    evaluate = jax.jit(lambda p, batch: loss(p, batch, jax.random.PRNGKey(173), 64, True))
    history, per_protein = [], []
    rng = np.random.default_rng(BASE.seed)
    order = []
    while len(order) < args.steps:
        order.extend(rng.permutation(len(selected)).tolist())
    started = time.monotonic()
    print(f'backend={jax.default_backend()} proteins={args.proteins} steps={args.steps}', flush=True)
    for index in range(args.steps + 1):
        if index:
            key, sample_key = jax.random.split(key)
            params, state, value = step(params, state, batches[order[index - 1]], sample_key)
            if not np.isfinite(float(value)):
                raise FloatingPointError(f'nonfinite loss at step {index}')
        if index % args.every == 0 or index == args.steps:
            records = []
            for row, batch in zip(selected, batches):
                _, metrics = evaluate(params, batch)
                metrics = jax.tree.map(float, jax.device_get(metrics))
                if not all(np.isfinite(v) for v in metrics.values()):
                    raise FloatingPointError(f'nonfinite evaluation at step {index}')
                records.append(metrics)
                per_protein.append({'step': index, 'protein_id': row['protein_id'], **metrics})
            record = {'step': index, 'updates_per_protein': index / len(selected),
                      'elapsed_seconds': time.monotonic() - started,
                      **{k: float(np.mean([r[k] for r in records])) for k in records[0]}}
            history.append(record)
            _write_csv(out / 'memorization_metrics.csv', history)
            _write_csv(out / 'memorization_per_protein.csv', per_protein)
            (out / 'last_params.msgpack').write_bytes(serialization.to_bytes(jax.device_get(params)))
            print({k: round(record[k], 5) for k in (
                'step', 'total', 'coordinate_es_global_accuracy', 'rms_spread', 'peptide_cn_mae',
            )}, flush=True)
    print(f'completed: {out}', flush=True)


if __name__ == '__main__':
    main()
