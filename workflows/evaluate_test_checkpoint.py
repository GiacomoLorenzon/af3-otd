"""Compare emergent OTD confidence and AF3 on test, freezing validation-best weights."""
import argparse
import csv
import hashlib
import json
import shutil
import time
from dataclasses import asdict, replace
from pathlib import Path

import jax
import numpy as np
from flax import serialization
from af3_otd.training.run import ModelConfig, _initialise, _load, _padding_for, _sample, _batch
from workflows.compare_checkpoint_confidence import compare
from workflows.train_sparse_transformer_long import LONG_RUN


def save_ensemble(params, row, directory, key, count, config, sample):
    item = _load(row, _padding_for(row, config))
    residuals, coordinates = [], []
    remaining = count
    while remaining:
        current = min(4, remaining)
        key, sample_key = jax.random.split(key)
        residual, coordinate, _ = sample(params, _batch(item), sample_key, current, config.model)
        residuals.append(np.asarray(residual))
        coordinates.append(np.asarray(coordinate))
        remaining -= current
    length = item["length"]
    residual = np.concatenate(residuals, axis=1)[0, :, :length]
    coordinate = np.concatenate(coordinates, axis=1)[0, :, :length]
    directory.mkdir(exist_ok=True)
    np.savez_compressed(directory / f"00_{row['protein_id']}.npz",
        residual_samples=residual[..., 1, :], coordinate_samples=coordinate[..., 1, :],
        target_residual=item["residual"][:length], x_pred=item["x_pred"][:length],
        x_true=item["x_true"][:length], backbone_samples=coordinate,
        backbone_residual_samples=residual, backbone_pred=item["backbone_pred"][:length],
        backbone_true=item["backbone_true"][:length], backbone_atom_mask=item["backbone_atom_mask"][:length])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_dir", type=Path)
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--split", choices=("test", "validation"), default="test")
    args = parser.parse_args()
    for _ in range(10):
        metadata = (args.run_dir / "best_validation.json").read_bytes()
        weights = (args.run_dir / "best_validation_params.msgpack").read_bytes()
        time.sleep(0.1)
        if metadata == (args.run_dir / "best_validation.json").read_bytes():
            break
    else:
        raise RuntimeError("checkpoint changed repeatedly; retry")
    best = json.loads(metadata)
    dest = args.run_dir / f"{args.split}_evaluations" / f"epoch{best['epoch']:03d}_k{args.samples}"
    dest.mkdir(parents=True, exist_ok=True)
    snapshot = dest / "checkpoint_params.msgpack"
    if snapshot.exists() and snapshot.read_bytes() != weights:
        raise RuntimeError("existing snapshot differs")
    snapshot.write_bytes(weights)
    (dest / "best_validation.json").write_bytes(metadata)
    shutil.copyfile(args.run_dir / "training_config.json", dest / "training_config.json")
    rows = list(csv.DictReader((args.run_dir / "manifest.csv").open()))
    test = [row for row in rows if row["split"] == args.split]
    assert test, f"empty {args.split} split"
    with (dest / "manifest.csv").open("w") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(test)
    (dest / "evaluation_protocol.json").write_text(json.dumps({
        "split": args.split, "proteins": len(test), "samples": args.samples,
        "checkpoint_epoch": best["epoch"], "checkpoint_sha256": hashlib.sha256(weights).hexdigest(),
        "seed": 173, "checkpoint_selected_on_this_split": args.split == "validation",
    }, indent=2))
    saved = json.loads((dest / "training_config.json").read_text())
    model = ModelConfig(**{name: saved.get("model", saved).get(name, default)
                           for name, default in asdict(ModelConfig()).items()})
    config = replace(LONG_RUN, output_dir=dest, model=model, pad_to=saved["pad_to"],
                     padding_buckets=tuple(saved["padding_buckets"]))
    params = _initialise(model, _load(test[0], _padding_for(test[0], config)), jax.random.PRNGKey(0))
    params = serialization.from_bytes(params, weights)
    sample = jax.jit(_sample, static_argnums=(3, 4))
    for index, row in enumerate(test):
        target = dest / "samples" / f"00_{row['protein_id']}.npz"
        if not target.exists():
            save_ensemble(params, row, dest / "samples",
                          jax.random.fold_in(jax.random.PRNGKey(173), index),
                          args.samples, config, sample)
        print(f"samples {index + 1}/{len(test)} {row['protein_id']}", flush=True)
    print("Evaluating confidence against experimental structures", flush=True)
    summary = compare(dest)
    print(json.dumps(summary, indent=2), flush=True)
    print(f"COMPLETE {dest}", flush=True)


if __name__ == "__main__":
    main()
