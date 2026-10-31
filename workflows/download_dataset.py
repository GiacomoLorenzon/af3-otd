"""Download post-2024 protein structures and prepare AlphaFold 3 jobs."""

import argparse
import csv
import json
from pathlib import Path

import gemmi
import requests
from rich.console import Console
from rich.progress import track

SEARCH_URL = "https://search.rcsb.org/rcsbsearch/v2/query"
GRAPHQL_URL = "https://data.rcsb.org/graphql"
console = Console()


def search(after: str, resolution: float, limit: int) -> list[str]:
    filters = [
        ("rcsb_accession_info.initial_release_date", "greater_or_equal", after),
        ("rcsb_entry_info.polymer_entity_count_protein", "equals", 1),
        ("rcsb_entry_info.selected_polymer_entity_types", "exact_match", "Protein (only)"),
        ("rcsb_entry_info.resolution_combined", "less_or_equal", resolution),
    ]
    nodes = [
        {"type": "terminal", "service": "text", "parameters": {
            "attribute": attribute, "operator": operator, "value": value,
        }}
        for attribute, operator, value in filters
    ]
    request = {
        "query": {"type": "group", "logical_operator": "and", "nodes": nodes},
        "return_type": "entry",
        "request_options": {
            "paginate": {"start": 0, "rows": limit},
            "sort": [{"sort_by": "rcsb_accession_info.initial_release_date", "direction": "asc"}],
        },
    }
    response = requests.post(SEARCH_URL, json=request, timeout=120)
    response.raise_for_status()
    return [item["identifier"] for item in response.json().get("result_set", [])]


def release_dates(ids: list[str]) -> dict[str, str]:
    query = """query($ids:[String!]!){entries(entry_ids:$ids){rcsb_id rcsb_accession_info{initial_release_date}}}"""
    response = requests.post(
        GRAPHQL_URL, json={"query": query, "variables": {"ids": ids}}, timeout=120
    )
    response.raise_for_status()
    entries = response.json()["data"]["entries"]
    return {
        entry["rcsb_id"]: entry["rcsb_accession_info"]["initial_release_date"]
        for entry in entries
    }


def sequence(path: Path) -> tuple[str, str]:
    structure = gemmi.read_structure(str(path))
    chain = max(structure[0], key=lambda item: len(item.get_polymer()))
    letters = []
    for residue in chain.get_polymer():
        info = gemmi.find_tabulated_residue(residue.name)
        letters.append(info.one_letter_code.upper() if info.is_amino_acid() else "X")
    return "".join(letters), chain.name


def split_for(pdb_id: str) -> str:
    bucket = int.from_bytes(pdb_id.encode(), "little") % 10
    return "train" if bucket < 7 else "validation" if bucket < 9 else "test"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--after", default="2025-01-01")
    parser.add_argument("--resolution", type=float, default=3.5)
    parser.add_argument("--limit", type=int, default=300)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args()

    ids = search(args.after, args.resolution, args.limit)
    dates = release_dates(ids)
    structure_dir = args.data_dir / "experimental"
    input_dir = args.data_dir / "af3_inputs"
    structure_dir.mkdir(parents=True, exist_ok=True)
    input_dir.mkdir(parents=True, exist_ok=True)

    rows = []
    for pdb_id in track(ids, description="Downloading structures", console=console):
        cif = structure_dir / f"{pdb_id.lower()}.cif"
        if not cif.exists():
            response = requests.get(
                f"https://files.rcsb.org/download/{pdb_id}.cif", timeout=120
            )
            response.raise_for_status()
            cif.write_bytes(response.content)
        try:
            protein_sequence, chain = sequence(cif)
        except Exception as error:
            console.print(f"[yellow]Skipping {pdb_id}: {error}[/yellow]")
            continue
        if not 30 <= len(protein_sequence) <= 384 or "X" in protein_sequence:
            continue

        name = pdb_id.lower()
        job = {
            "name": name,
            "sequences": [{"protein": {"id": "A", "sequence": protein_sequence}}],
            "modelSeeds": [1],
            "dialect": "alphafold3",
            "version": 1,
        }
        job_path = input_dir / f"{name}.json"
        job_path.write_text(json.dumps(job, indent=2))
        rows.append({
            "protein_id": name,
            "release_date": dates[pdb_id],
            "target_cif": str(cif),
            "target_chain": chain,
            "sequence": protein_sequence,
            "split": split_for(pdb_id),
            "af3_input_json": str(job_path),
        })

    if not rows:
        raise RuntimeError("No structures matched the dataset criteria")
    manifest = args.data_dir / "manifest_candidates.csv"
    with manifest.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    console.print(f"[green]Wrote {len(rows)} candidates to {manifest}[/green]")


if __name__ == "__main__":
    main()
