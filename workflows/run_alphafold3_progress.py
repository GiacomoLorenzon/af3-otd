"""Run the existing AlphaFold 3 Docker workflow with resumable Rich progress."""

from __future__ import annotations

import argparse
import csv
import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

from rich.console import Console
from rich.progress import (
    BarColumn,
    MofNCompleteColumn,
    Progress,
    SpinnerColumn,
    TextColumn,
    TimeElapsedColumn,
    TimeRemainingColumn,
)


console = Console()


def job_name(path: Path) -> str:
    payload = json.loads(path.read_text())
    name = str(payload.get("name", path.stem)).strip().lower()
    if not name or "/" in name:
        raise ValueError(f"invalid AF3 job name in {path}: {name!r}")
    return name


def complete(output_dir: Path, name: str) -> bool:
    directory = output_dir / name
    return all((directory / relative).is_file() for relative in (
        f"{name}_model.cif",
        f"{name}_confidences.json",
        f"seed-1_embeddings/{name}_seed-1_embeddings.npz",
        f"seed-1_distogram/{name}_seed-1_distogram.npz",
    ))


def docker_command(input_dir: Path, output_dir: Path, image: str) -> list[str]:
    model_dir = os.environ.get("AF3_MODEL_DIR")
    database_dir = os.environ.get("AF3_DATABASE_DIR")
    if not model_dir or not database_dir:
        raise RuntimeError("Set AF3_MODEL_DIR and AF3_DATABASE_DIR")
    return [
        "docker", "run", "--rm", "--gpus", "all",
        "--user", f"{os.getuid()}:{os.getgid()}",
        "--env", f"XLA_PYTHON_CLIENT_PREALLOCATE={os.environ.get('AF3_XLA_PREALLOCATE', 'false')}",
        "--volume", f"{input_dir.resolve()}:/data/af_input:ro",
        "--volume", f"{output_dir.resolve()}:/data/af_output",
        "--volume", f"{Path(model_dir).resolve()}:/data/models:ro",
        "--volume", f"{Path(database_dir).resolve()}:/data/public_databases:ro",
        image, "python", "run_alphafold.py",
        "--input_dir=/data/af_input",
        "--output_dir=/data/af_output",
        "--model_dir=/data/models",
        "--db_dir=/data/public_databases",
        "--save_embeddings=true",
        "--save_distogram=true",
    ]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--image", default="alphafold3")
    parser.add_argument("--poll-seconds", type=float, default=5.0)
    parser.add_argument("--log", type=Path)
    parser.add_argument("--retries", type=int, default=1)
    args = parser.parse_args()
    if args.retries < 0:
        parser.error("--retries must be non-negative")
    inputs = sorted(args.input_dir.glob("*.json"))
    if not inputs:
        raise FileNotFoundError(f"No JSON jobs in {args.input_dir}")
    jobs = {job_name(path): path for path in inputs}
    if len(jobs) != len(inputs):
        raise ValueError("Duplicate AF3 job names")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    staging = args.output_dir / ".single_job_input"
    staging.mkdir(exist_ok=True)
    log_dir = args.output_dir / "logs"
    log_dir.mkdir(exist_ok=True)
    failures = []
    done = sum(complete(args.output_dir, name) for name in jobs)
    console.print(f"AF3 jobs: {len(jobs)}, already complete: {done}, pending: {len(jobs)-done}")
    columns = (
        SpinnerColumn(), TextColumn("{task.description}"), BarColumn(),
        MofNCompleteColumn(), TimeElapsedColumn(), TimeRemainingColumn(),
        TextColumn("{task.fields[current]}"),
    )
    try:
        with Progress(*columns, console=console) as progress:
            task = progress.add_task("AF3 inference", total=len(jobs), completed=done, current="starting")
            for name, source in jobs.items():
                if complete(args.output_dir, name):
                    continue
                success = False
                for attempt in range(args.retries + 1):
                    if complete(args.output_dir, name):
                        success = True
                        break
                    # Only an incomplete directory for THIS job is cleared.
                    directory = args.output_dir / name
                    if directory.exists():
                        shutil.rmtree(directory)
                    for previous in staging.glob("*.json"):
                        previous.unlink()
                    shutil.copyfile(source, staging / f"{name}.json")
                    command = docker_command(staging, args.output_dir, args.image)
                    log_path = log_dir / f"{name}.log"
                    progress.update(task, current=f"{name} attempt {attempt+1}")
                    with log_path.open("a") as log:
                        log.write(f"\n=== Attempt {attempt+1} ===\n")
                        log.flush()
                        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
                        try:
                            while process.poll() is None:
                                time.sleep(args.poll_seconds)
                        except KeyboardInterrupt:
                            process.send_signal(signal.SIGINT)
                            try:
                                process.wait(timeout=20)
                            except subprocess.TimeoutExpired:
                                process.terminate()
                            raise
                        code = process.wait()
                    if code == 0 and complete(args.output_dir, name):
                        success = True
                        break
                    console.print(f"[yellow]{name} failed on attempt {attempt+1} (exit {code}), log: {log_path}[/yellow]")
                if success:
                    done += 1
                    progress.update(task, completed=done, current=name)
                else:
                    failures.append({"protein_id": name, "log": str(log_dir / f"{name}.log")})
            progress.update(task, current="finished")
    except KeyboardInterrupt:
        console.print("Interrupted. Rerun the same command to resume completed jobs.")
        raise SystemExit(130)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    failure_file = args.output_dir / "failed_jobs.csv"
    if failures:
        with failure_file.open("w", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=["protein_id", "log"])
            writer.writeheader()
            writer.writerows(failures)
    else:
        failure_file.unlink(missing_ok=True)
    console.print(f"Completed: {done}/{len(jobs)}; failed: {len(failures)}")
    if failures:
        raise SystemExit(f"{len(failures)} jobs failed; see {failure_file}")


if __name__ == "__main__":
    main()
