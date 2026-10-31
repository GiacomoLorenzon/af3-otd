"""Run the existing AlphaFold 3 Docker workflow with resumable Rich progress."""

from __future__ import annotations

import argparse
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
    args = parser.parse_args()

    inputs = sorted(args.input_dir.glob("*.json"))
    if not inputs:
        raise FileNotFoundError(
            f"no AF3 JSON jobs in {args.input_dir}. Prepare them first with:\n"
            "  PYTHONPATH=src .venv313/bin/python "
            "workflows/prepare_dataset_2048_128_256.py "
            "--data-dir data/inference_2048_128_256"
        )
    jobs = {job_name(path): path for path in inputs}
    if len(jobs) != len(inputs):
        raise ValueError("duplicate AF3 job names")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    pending = {name: path for name, path in jobs.items() if not complete(args.output_dir, name)}
    if not pending:
        console.print(f"[green]All {len(jobs)} AF3 jobs are already complete.[/green]")
        return

    staging = args.output_dir / ".pending_inputs"
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir()
    for name, source in pending.items():
        shutil.copyfile(source, staging / f"{name}.json")

    log_path = args.log or args.output_dir / "alphafold3.log"
    command = docker_command(staging, args.output_dir, args.image)
    console.print(
        f"[bold]AlphaFold 3[/bold] · {len(jobs) - len(pending)} complete · "
        f"{len(pending)} pending · log [cyan]{log_path}[/cyan]"
    )

    columns = (
        SpinnerColumn(), TextColumn("{task.description}"), BarColumn(),
        MofNCompleteColumn(), TimeElapsedColumn(), TimeRemainingColumn(),
        TextColumn("{task.fields[current]}"),
    )
    process = None
    try:
        with log_path.open("a") as log, Progress(*columns, console=console) as progress:
            task = progress.add_task(
                "AF3 inference", total=len(jobs), completed=len(jobs) - len(pending),
                current="starting container",
            )
            process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
            last_done: set[str] = set(jobs) - set(pending)
            while process.poll() is None:
                done = {name for name in jobs if complete(args.output_dir, name)}
                newest = sorted(done - last_done)
                progress.update(
                    task, completed=len(done),
                    current=(newest[-1].upper() if newest else "running"),
                )
                last_done = done
                time.sleep(args.poll_seconds)
            done = {name for name in jobs if complete(args.output_dir, name)}
            progress.update(task, completed=len(done), current="finished")
    except KeyboardInterrupt:
        if process is not None and process.poll() is None:
            process.send_signal(signal.SIGINT)
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.terminate()
        raise SystemExit("Interrupted; rerun the same command to resume.")
    finally:
        shutil.rmtree(staging, ignore_errors=True)

    missing = sorted(name for name in jobs if not complete(args.output_dir, name))
    if process is None or process.returncode != 0 or missing:
        preview = ", ".join(name.upper() for name in missing[:12])
        raise SystemExit(
            f"AF3 stopped with code {None if process is None else process.returncode}; "
            f"{len(missing)} incomplete ({preview}). Inspect {log_path} and rerun to resume."
        )
    console.print(f"[green]Completed all {len(jobs)} AF3 jobs.[/green]")


if __name__ == "__main__":
    main()
