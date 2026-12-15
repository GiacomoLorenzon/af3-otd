"""Export selected structures plus full validation statistics for Pages."""
import json
import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
DEMO = ROOT / "public-demo"
MODEL = "direct_af3_signed_relative20_large_n2046_k24_e40_lr1e4_s0_confidence020"
CHECKPOINT = "validation_epoch030_k128"
IDS = ("7hto", "7ibr", "7zpe", "8rs7", "9i37", "9oqk", "9qnp", "9q1m", "9vp3", "9s02")


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))


def export(root):
    registry = json.loads((PUBLIC / "data/models/index.json").read_text())
    model = next(m for m in registry["models"] if m["id"] == MODEL)
    checkpoint = next(c for c in model["checkpoints"] if c["id"] == CHECKPOINT)
    base = checkpoint["base"].lstrip("/")
    source = PUBLIC / base
    index = json.loads((source / "index.json").read_text())
    index["validation_metrics"] = index["proteins"]
    index["proteins"] = [p for p in index["proteins"] if p["id"] in IDS]
    if len(index["proteins"]) != len(IDS):
        raise ValueError("Missing validation examples")
    for rows in index["dataset_statistics"].values():
        for row in rows:
            if row["protein_id"] not in IDS:
                row["structure"] = None
    samples = ROOT.parent / "runs" / MODEL / "validation_evaluations/epoch030_k128/samples"
    for row in index["proteins"]:
        pid = row["id"]
        path = Path("proteins") / (pid + ".json")
        payload = json.loads((source / path).read_text())
        cache = ROOT / "node_modules/.cache/inspection" / MODEL / "validation/epoch030_k128" / (pid + ".json")
        sample = samples / ("00_" + pid + ".npz")
        dependencies = [sample, ROOT / "scripts/consistency.py", ROOT.parent / "src/af3_otd/geometry/evaluation.py"]
        if cache.exists() and cache.stat().st_mtime > max(p.stat().st_mtime for p in dependencies):
            metrics = json.loads(cache.read_text())
        else:
            from consistency import inspect, safe_json
            metrics = json.loads(safe_json(inspect(sample)))
            write(cache, metrics)
        payload["consistency"] = metrics
        for key in ("residue", "pair"):
            row["metrics"]["epsilon_df_" + key] = metrics[key]["rho"]
        write(root / base / path, payload)
        for url in set(payload["files"].values()):
            if not url:
                continue
            relative = Path(url.lstrip("/"))
            if not relative.is_relative_to("data") or ".." in relative.parts or relative.suffix != ".pdb":
                raise ValueError(url)
            (root / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(PUBLIC / relative, root / relative)
    write(root / base / "index.json", index)
    model.update(base=checkpoint["base"], checkpoints=[checkpoint])
    write(root / "data/models/index.json", dict(schema_version=1, models=[model]))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        export(Path(folder))
        if (DEMO / "data").exists():
            shutil.rmtree(DEMO / "data")
        shutil.move(Path(folder) / "data", DEMO / "data")
    print(f"Exported {MODEL}, {CHECKPOINT}, {len(IDS)} structures")
