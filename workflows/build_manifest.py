"""Join experimental targets to complete AlphaFold 3 outputs."""

import argparse
import csv
from pathlib import Path

from rich.console import Console
from rich.progress import track

console = Console()


def first(directory: Path, pattern: str) -> Path | None:
    matches = sorted(directory.glob(pattern))
    return matches[0] if matches else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidates", type=Path, required=True)
    parser.add_argument("--af3-output", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    with args.candidates.open() as handle:
        candidates = list(csv.DictReader(handle))

    rows = []
    for row in track(candidates, description="Building manifest", console=console):
        directory = args.af3_output / row["protein_id"]
        files = {
            "prediction_cif": first(directory, "*_model.cif"),
            "confidence_json": first(directory, "*_confidences.json"),
            "embeddings_npz": first(directory, "seed-*_embeddings/*_embeddings.npz"),
            "distogram_npz": first(directory, "seed-*_distogram/*_distogram.npz"),
        }
        if not all(files.values()):
            console.print(f"[yellow]Skipping incomplete {row['protein_id']}[/yellow]")
            continue
        row.update({name: str(path) for name, path in files.items()})
        row["pred_chain"] = "A"
        rows.append(row)

    if not rows:
        raise RuntimeError("No complete AlphaFold 3 outputs found")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    console.print(f"[green]Wrote {len(rows)} rows to {args.output}[/green]")


if __name__ == "__main__":
    main()
