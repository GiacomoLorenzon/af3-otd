"""Signed large baseline with ensemble confidence supervision."""
import json
from dataclasses import fields, replace
from pathlib import Path

from af3_otd.training.run import ModelConfig, RunConfig, train

BASE_DIR = Path("runs/direct_af3_signed_relative20_large_n2046_k24_e40_lr1e4_s0")


def baseline_config():
    """Recover the exact baseline settings without loading historical runs or weights."""
    saved = json.loads((BASE_DIR / "training_config.json").read_text())
    saved.setdefault("lambda_confidence", 0.0)
    model = ModelConfig(**{f.name: saved[f.name] for f in fields(ModelConfig)})
    options = {f.name: saved[f.name] for f in fields(RunConfig) if f.name != "model"}
    for key, value in options.items():
        if isinstance(value, list):
            options[key] = tuple(value)
    options.update(manifest=Path(saved["manifest"]), output_dir=BASE_DIR,
                   initial_checkpoint=None, evaluate_test=False)
    return RunConfig(model=model, **options)


BASE = baseline_config()

RUN = replace(
    BASE,
    output_dir=Path(f"{BASE.output_dir}_confidence005"),
    lambda_confidence=0.05,
)

if __name__ == "__main__":
    train(RUN)
