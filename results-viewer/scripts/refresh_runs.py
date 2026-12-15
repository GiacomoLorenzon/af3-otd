#!/usr/bin/env python3
"""Ingest completed or updated evaluation runs into the local viewer."""

from __future__ import annotations

import csv
from functools import lru_cache

import gemmi
import subprocess
import sys
import shutil
import json
from pathlib import Path
from export_run import confidence_variants


VIEWER_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = VIEWER_ROOT.parent
RUNS_ROOT = PROJECT_ROOT / "runs"
MODELS_ROOT = VIEWER_ROOT / "public" / "data" / "models"
EXPORTER = VIEWER_ROOT / "scripts" / "export_run.py"
CATALOG = VIEWER_ROOT / "scripts" / "rebuild_catalog.mjs"


def is_complete(run_dir: Path) -> bool:
    if not (run_dir / "manifest.csv").is_file():
        return False
    return bool(list(confidence_variants(run_dir))) or any(
        (run_dir / f"evaluation_per_protein{suffix}.csv").is_file()
        and (run_dir / f"evaluation_summary{suffix}.csv").is_file()
        and any((run_dir / f"evaluation_artifacts{suffix}").glob("*.npz"))
        for suffix in ("", "_last")
    )


def needs_export(run_dir: Path) -> bool:
    variants = list(confidence_variants(run_dir))
    if variants:
        for checkpoint, folder in variants:
            index = MODELS_ROOT / f"{run_dir.name}--{checkpoint}" / "index.json"
            sources = [EXPORTER, folder / "confidence_summary.json", run_dir / "train_log.csv",
                       *folder.glob("samples/*.npz"), *folder.glob("confidence_artifacts/*.npz")]
            if not index.exists() or any(p.exists() and p.stat().st_mtime_ns > index.stat().st_mtime_ns for p in sources):
                return True
        return False
    suffix = "" if (run_dir / "evaluation_artifacts").is_dir() else "--last"
    index = MODELS_ROOT / (run_dir.name + suffix) / "index.json"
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
        run_dir / "evaluation_per_protein_last.csv",
        run_dir / "evaluation_summary_last.csv",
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


@lru_cache(maxsize=None)
def mean_ca_plddt(path: Path, chain_id: str) -> float | None:
    """AF3 stores per-atom pLDDT in the B-factor column of its prediction."""
    try:
        chain = gemmi.read_structure(str(path))[0][chain_id]
        scores = [atom.b_iso for residue in chain.get_polymer()
                  if (atom := residue.find_atom("CA", "*")) is not None
                  and 0 <= atom.b_iso <= 100]
    except (OSError, RuntimeError, ValueError, IndexError, KeyError):
        return None
    return round(sum(scores) / len(scores), 3) if scores else None


def add_dataset_confidence(run_dir: Path) -> None:
    """Enrich cached exports without rebuilding all structure files."""
    with (run_dir / "manifest.csv").open() as handle:
        manifest = {row["protein_id"]: row for row in csv.DictReader(handle)}
    for path in MODELS_ROOT.glob(run_dir.name + "*/index.json"):
        if dataset_run_name(path.parent.name) != run_dir.name:
            continue
        index = json.loads(path.read_text())
        changed = False
        for rows in index.get("dataset_statistics", {}).values():
            for record in rows:
                if record.get("af3_mean_plddt") is not None:
                    continue
                row = manifest.get(record["protein_id"], {})
                if not row.get("prediction_cif"):
                    continue
                score = mean_ca_plddt(PROJECT_ROOT / row["prediction_cif"], row.get("pred_chain", "A"))
                if score is not None:
                    record["af3_mean_plddt"] = score
                    changed = True
        if changed:
            path.write_text(json.dumps(index, separators=(",", ":")))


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
    for run_dir in complete:
        add_dataset_confidence(run_dir)
    subprocess.run(["node", str(CATALOG)], cwd=VIEWER_ROOT, check=True)
    print(
        f"refreshed {len(candidates)} run{'s' if len(candidates) != 1 else ''}; "
        f"removed {removed} stale export{'s' if removed != 1 else ''}"
    )


if __name__ == "__main__":
    main()
