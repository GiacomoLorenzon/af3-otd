#!/usr/bin/env python3
"""Build a small, trackable dashboard dataset from two representative proteins."""
from __future__ import annotations

import json
import shutil
from pathlib import Path


VIEWER_ROOT = Path(__file__).resolve().parents[1]
SOURCE = VIEWER_ROOT / "public" / "data" / "models"
TARGET = VIEWER_ROOT / "public-demo" / "data" / "models"
PROTEINS = ("9wyy", "9wwv")


def compact_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, separators=(",", ":")))


def main() -> None:
    registry_path = SOURCE / "index.json"
    if not registry_path.is_file():
        raise SystemExit("Full viewer data is missing; run npm run sync first")

    demo_public = VIEWER_ROOT / "public-demo"
    shutil.rmtree(TARGET, ignore_errors=True)
    demo_public.mkdir(parents=True, exist_ok=True)
    for name in ("icon-mark.png", "icon.pdf", "icon.png"):
        shutil.copy2(VIEWER_ROOT / "public" / name, demo_public / name)
    shutil.copytree(
        VIEWER_ROOT / "public" / "fonts", demo_public / "fonts", dirs_exist_ok=True
    )
    registry = json.loads(registry_path.read_text())
    available_models = []
    copied = 0

    for model in registry.get("models", []):
        checkpoints = []
        for checkpoint in model.get("checkpoints", []):
            dataset_id = checkpoint["base"].rstrip("/").rsplit("/", 1)[-1]
            source_root = SOURCE / dataset_id
            index_path = source_root / "index.json"
            if not index_path.is_file():
                continue
            index = json.loads(index_path.read_text())
            selected = [row for row in index.get("proteins", []) if row.get("id") in PROTEINS]
            if len(selected) != len(PROTEINS):
                continue

            target_root = TARGET / dataset_id
            compact_json(target_root / "index.json", {**index, "proteins": selected})
            for protein_id in PROTEINS:
                payload = json.loads((source_root / "proteins" / f"{protein_id}.json").read_text())
                compact_json(target_root / "proteins" / f"{protein_id}.json", payload)
                for url in set(payload["files"].values()):
                    filename = Path(url).name
                    destination = target_root / "structures" / filename
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(source_root / "structures" / filename, destination)
            checkpoints.append(checkpoint)
            copied += 1

        if checkpoints:
            available_models.append({**model, "base": checkpoints[0]["base"], "checkpoints": checkpoints})

    compact_json(TARGET / "index.json", {
        "schema_version": registry.get("schema_version", 1),
        "models": available_models,
    })
    print(f"Demo dataset: {len(PROTEINS)} proteins, {len(available_models)} models, {copied} checkpoints")


if __name__ == "__main__":
    main()
