"""Prepare the 2048/128/256 AF3 dataset with temporal and homology isolation."""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
import shutil
import subprocess
from pathlib import Path

import gemmi
import requests
from rich.console import Console
from rich.progress import track


SEARCH_URL = "https://search.rcsb.org/rcsbsearch/v2/query"
GRAPHQL_URL = "https://data.rcsb.org/graphql"
FILES_URL = "https://files.rcsb.org/download"
SPLITS = {
    # Training may use historical PDB entries; only validation/test must be
    # post-AF3-publication. Held-out homologues are excluded after clustering.
    "train": ("1970-01-01", "2024-05-08", 2048, 30000),
    "validation": ("2024-05-09", "2025-12-31", 128, 4000),
    "test": ("2026-01-01", "2026-12-31", 256, 6000),
}
console = Console()


def search(start: str, stop: str, resolution: float, limit: int) -> list[str]:
    filters = (
        ("rcsb_accession_info.initial_release_date", "greater_or_equal", start),
        ("rcsb_accession_info.initial_release_date", "less_or_equal", stop),
        ("rcsb_entry_info.polymer_entity_count_protein", "equals", 1),
        ("rcsb_entry_info.selected_polymer_entity_types", "exact_match", "Protein (only)"),
        ("rcsb_entry_info.resolution_combined", "less_or_equal", resolution),
    )
    nodes = [{"type": "terminal", "service": "text", "parameters": {
        "attribute": attribute, "operator": operator, "value": value,
    }} for attribute, operator, value in filters]
    ids = []
    page_size = min(10_000, limit)
    while len(ids) < limit:
        payload = {
            "query": {"type": "group", "logical_operator": "and", "nodes": nodes},
            "return_type": "entry",
            "request_options": {
                "paginate": {
                    "start": len(ids),
                    "rows": min(page_size, limit - len(ids)),
                },
                "sort": [{
                    "sort_by": "rcsb_accession_info.initial_release_date",
                    "direction": "desc",
                }],
            },
        }
        response = requests.post(SEARCH_URL, json=payload, timeout=180)
        response.raise_for_status()
        page = [item["identifier"] for item in response.json().get("result_set", [])]
        if not page:
            break
        ids.extend(page)
        if len(page) < payload["request_options"]["paginate"]["rows"]:
            break
    return ids


def metadata(ids: list[str]) -> list[dict[str, object]]:
    query = """query($ids:[String!]!){entries(entry_ids:$ids){
      rcsb_id rcsb_accession_info{initial_release_date}
      exptl{method} rcsb_entry_info{resolution_combined}
      polymer_entities{entity_poly{pdbx_seq_one_letter_code_can}
      rcsb_polymer_entity_container_identifiers{auth_asym_ids}}
    }}"""
    rows = []
    for start in track(range(0, len(ids), 200), description="Fetching RCSB metadata"):
        chunk = ids[start:start + 200]
        response = requests.post(
            GRAPHQL_URL,
            json={"query": query, "variables": {"ids": chunk}},
            timeout=180,
        )
        response.raise_for_status()
        for entry in response.json()["data"]["entries"]:
            if not entry or not entry.get("polymer_entities"):
                continue
            entity = entry["polymer_entities"][0]
            sequence = "".join(
                str(entity["entity_poly"]["pdbx_seq_one_letter_code_can"]).split()
            ).upper()
            resolution = entry["rcsb_entry_info"].get("resolution_combined") or []
            rows.append({
                "protein_id": entry["rcsb_id"].lower(),
                "release_date": entry["rcsb_accession_info"]["initial_release_date"],
                "experimental_method": "; ".join(
                    item["method"] for item in (entry.get("exptl") or [])
                ),
                "resolution_angstrom": min(resolution) if resolution else "",
                "sequence": sequence,
            })
    return rows


def write_fasta(rows: list[dict[str, object]], path: Path) -> None:
    with path.open("w") as handle:
        for row in rows:
            handle.write(f">{row['split']}|{row['protein_id']}\n{row['sequence']}\n")


def run_mmseqs(fasta: Path, directory: Path, image: str) -> Path:
    prefix = directory / "clusters"
    temporary = directory / "tmp"
    # easy-cluster refuses to reuse an existing output prefix. These are all
    # reproducible intermediates, so clear only its known outputs on reruns.
    for suffix in ("_cluster.tsv", "_rep_seq.fasta", "_all_seqs.fasta"):
        prefix.with_name(prefix.name + suffix).unlink(missing_ok=True)
    shutil.rmtree(temporary, ignore_errors=True)
    if shutil.which("mmseqs"):
        command = [
            "mmseqs", "easy-cluster", str(fasta), str(prefix), str(temporary),
            "--min-seq-id", "0.3", "-c", "0.8", "--cov-mode", "0",
        ]
    elif shutil.which("docker"):
        command = [
            "docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}",
            "-v", f"{directory.resolve()}:/work", image,
            "easy-cluster", "/work/candidates.fasta", "/work/clusters",
            "/work/tmp", "--min-seq-id", "0.3", "-c", "0.8", "--cov-mode", "0",
        ]
    else:
        raise RuntimeError("MMseqs2 or Docker is required for homology isolation")
    console.print("[bold]Clustering sequences with MMseqs2…[/bold]")
    subprocess.run(command, check=True)
    return prefix.with_name(prefix.name + "_cluster.tsv")


def cluster_map(path: Path) -> dict[str, str]:
    mapping = {}
    with path.open() as handle:
        for line in handle:
            representative, member = line.rstrip().split("\t")
            mapping[member] = representative
    return mapping


def balanced_select(
    candidates: list[dict[str, object]], count: int, used_clusters: set[str], seed: int,
) -> list[dict[str, object]]:
    rng = random.Random(seed)
    bins = ((30, 100), (101, 200), (201, 300), (301, 384))
    available = {bounds: [] for bounds in bins}
    seen = set()
    for row in candidates:
        cluster = str(row["cluster"])
        if cluster in used_clusters or cluster in seen:
            continue
        length = len(str(row["sequence"]))
        for bounds in bins:
            if bounds[0] <= length <= bounds[1]:
                available[bounds].append(row)
                seen.add(cluster)
                break
    for values in available.values():
        rng.shuffle(values)
    selected = []
    while len(selected) < count and any(available.values()):
        for bounds in bins:
            if available[bounds] and len(selected) < count:
                selected.append(available[bounds].pop())
    if len(selected) != count:
        raise RuntimeError(f"only {len(selected)} cluster-isolated candidates for requested {count}")
    used_clusters.update(str(row["cluster"]) for row in selected)
    return selected


def chain_sequence(path: Path) -> tuple[str, str]:
    structure = gemmi.read_structure(str(path))
    chain = max(structure[0], key=lambda item: len(item.get_polymer()))
    letters = []
    for residue in chain.get_polymer():
        info = gemmi.find_tabulated_residue(residue.name)
        letters.append(info.one_letter_code.upper() if info.is_amino_acid() else "X")
    return "".join(letters), chain.name


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path("data/inference_2048_128_256"))
    parser.add_argument("--resolution", type=float, default=3.5)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--mmseqs-image", default="ghcr.io/soedinglab/mmseqs2:latest")
    args = parser.parse_args()
    args.data_dir.mkdir(parents=True, exist_ok=True)

    candidates = []
    for split, (start, stop, _, limit) in SPLITS.items():
        console.print(f"[bold]{split}[/bold] · querying releases {start} through {stop}")
        ids = search(start, stop, args.resolution, limit)
        rows = metadata(ids)
        for row in rows:
            sequence = str(row["sequence"])
            if 30 <= len(sequence) <= 384 and "X" not in sequence:
                row["split"] = split
                candidates.append(row)
        console.print(f"  retained {sum(row['split'] == split for row in candidates)} candidates")

    cluster_dir = args.data_dir / ".mmseqs"
    cluster_dir.mkdir(exist_ok=True)
    fasta = cluster_dir / "candidates.fasta"
    write_fasta(candidates, fasta)
    clusters = cluster_map(run_mmseqs(fasta, cluster_dir, args.mmseqs_image))
    for row in candidates:
        key = f"{row['split']}|{row['protein_id']}"
        row["cluster"] = clusters.get(key, key)

    used_clusters: set[str] = set()
    selected = []
    # Protect the held-out sets first, then exclude their clusters from train.
    for offset, split in enumerate(("test", "validation", "train")):
        count = SPLITS[split][2]
        pool = [row for row in candidates if row["split"] == split]
        chosen = balanced_select(pool, count, used_clusters, args.seed + offset)
        selected.extend(chosen)
        console.print(f"[green]{split}: selected {len(chosen)} proteins[/green]")

    experimental = args.data_dir / "experimental"
    inputs = args.data_dir / "af3_inputs"
    experimental.mkdir(exist_ok=True)
    inputs.mkdir(exist_ok=True)
    output_rows = []
    for row in track(selected, description="Downloading structures and writing AF3 jobs"):
        protein_id = str(row["protein_id"])
        cif = experimental / f"{protein_id}.cif"
        if not cif.is_file():
            response = requests.get(f"{FILES_URL}/{protein_id.upper()}.cif", timeout=180)
            response.raise_for_status()
            cif.write_bytes(response.content)
        sequence, chain = chain_sequence(cif)
        if not 30 <= len(sequence) <= 384 or "X" in sequence:
            raise RuntimeError(f"selected structure became invalid after download: {protein_id}")
        job_path = inputs / f"{protein_id}.json"
        job_path.write_text(json.dumps({
            "name": protein_id,
            "sequences": [{"protein": {"id": "A", "sequence": sequence}}],
            "modelSeeds": [1], "dialect": "alphafold3", "version": 1,
        }, indent=2) + "\n")
        output_rows.append({
            "protein_id": protein_id,
            "release_date": row["release_date"],
            "experimental_method": row["experimental_method"],
            "resolution_angstrom": row["resolution_angstrom"],
            "target_cif": str(cif), "target_chain": chain,
            "sequence": sequence, "split": row["split"],
            "af3_input_json": str(job_path),
        })

    output_rows.sort(key=lambda row: (row["split"], row["protein_id"]))
    manifest = args.data_dir / "manifest_candidates.csv"
    with manifest.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=output_rows[0])
        writer.writeheader(); writer.writerows(output_rows)
    console.print(
        f"[green]Prepared {len(output_rows)} AF3 jobs and {manifest}[/green]"
    )


if __name__ == "__main__":
    main()
