#!/usr/bin/env python3
"""Ingest completed or updated evaluation runs into the local viewer."""

from __future__ import annotations

import subprocess
import sys
import shutil
import json
from pathlib import Path


VIEWER_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = VIEWER_ROOT.parent
RUNS_ROOT = PROJECT_ROOT / "runs"
MODELS_ROOT = VIEWER_ROOT / "public" / "data" / "models"
EXPORTER = VIEWER_ROOT / "scripts" / "export_run.py"
CATALOG = VIEWER_ROOT / "scripts" / "rebuild_catalog.mjs"


def is_complete(run_dir: Path) -> bool:
    required = (
        "manifest.csv",
        "evaluation_per_protein.csv",
        "evaluation_summary.csv",
    )
    artifacts = run_dir / "evaluation_artifacts"
    return (
        all((run_dir / name).is_file() for name in required)
        and artifacts.is_dir()
        and any(artifacts.glob("*.npz"))
    )


def needs_export(run_dir: Path) -> bool:
    index = MODELS_ROOT / run_dir.name / "index.json"
    if not index.is_file():
        return True
    if (run_dir / "train_log.csv").is_file():
        try:
            if not json.loads(index.read_text()).get("training_losses"):
                return True
        except (OSError, json.JSONDecodeError):
            return True
    exported_at = index.stat().st_mtime_ns
    artifact_files = tuple(
        path
        for directory in run_dir.glob("evaluation_artifacts*")
        if directory.is_dir()
        for path in directory.glob("*.npz")
    )
    sources = (
        EXPORTER,
        run_dir / "manifest.csv",
        run_dir / "evaluation_per_protein.csv",
        run_dir / "evaluation_summary.csv",
        run_dir / "train_log.csv",
        run_dir / "training_config.json",
        *artifact_files,
    )
    return any(path.is_file() and path.stat().st_mtime_ns > exported_at for path in sources)


def dataset_run_name(name: str) -> str:
    """Return the source run name for a best/alternate checkpoint export."""
    return name.rsplit("--", 1)[0]


def prune_stale_exports(complete_runs: set[str]) -> int:
    """Remove browser artifacts whose source run is no longer complete."""
    if not MODELS_ROOT.is_dir():
        return 0
    stale = [
        path
        for path in MODELS_ROOT.iterdir()
        if path.is_dir() and dataset_run_name(path.name) not in complete_runs
    ]
    for path in stale:
        shutil.rmtree(path)
    return len(stale)


def main() -> None:
    complete = sorted(
        run_dir
        for run_dir in RUNS_ROOT.iterdir()
        if run_dir.is_dir() and is_complete(run_dir)
    )
    removed = prune_stale_exports({run_dir.name for run_dir in complete})
    candidates = sorted(
        run_dir
        for run_dir in complete
        if needs_export(run_dir)
    )
    for position, run_dir in enumerate(candidates, 1):
        print(f"[{position}/{len(candidates)}] ingesting {run_dir.name}", flush=True)
        subprocess.run(
            [sys.executable, str(EXPORTER), str(run_dir)],
            cwd=VIEWER_ROOT,
            check=True,
        )
    subprocess.run(["node", str(CATALOG)], cwd=VIEWER_ROOT, check=True)
    print(
        f"refreshed {len(candidates)} run{'s' if len(candidates) != 1 else ''}; "
        f"removed {removed} stale export{'s' if removed != 1 else ''}"
    )


if __name__ == "__main__":
    main()
