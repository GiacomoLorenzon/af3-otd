"""Rank ensemble confidence weights on common validation support."""
import csv
import json
from pathlib import Path

import numpy as np
from af3_otd.geometry.evaluation import _rho
from workflows.train_direct_af3_confidence import BASE_DIR


def select(suffixes=("005", "010", "020")):
    folders = {}
    for suffix in suffixes:
        run = Path(f"{BASE_DIR}_confidence{suffix}")
        epoch = json.loads((run / "best_validation.json").read_text())["epoch"]
        folder = run / "validation_evaluations" / f"epoch{epoch:03d}_k128"
        protocol = json.loads((folder / "evaluation_protocol.json").read_text())
        assert (protocol["split"], protocol["samples"], protocol["seed"]) == ("validation", 128, 173)
        with (folder / "confidence_per_protein.csv").open() as handle:
            ids = [row["protein_id"] for row in csv.DictReader(handle)]
        assert len(set(ids)) == len(ids) == 128
        if folders:
            assert ids == proteins
        proteins = ids
        folders[suffix] = folder
    scores = {key: {} for key in ("AF3", *folders)}
    for metric, mask in (("plddt", "residue_mask"), ("pae", "pair_mask")):
        rows = []
        for protein in proteins:
            predictions = {}
            for key, folder in folders.items():
                with np.load(folder / "confidence_artifacts" / f"{protein}.npz") as data:
                    if not predictions:
                        observed = data[f"observed_{metric}"]
                        predictions["AF3"] = data[f"af3_{metric}"]
                        valid = data[mask].copy()
                    else:
                        np.testing.assert_allclose(observed, data[f"observed_{metric}"])
                        np.testing.assert_allclose(predictions["AF3"], data[f"af3_{metric}"])
                        valid &= data[mask]
                    predictions[key] = data[f"otd_{metric}"]
            for values in (observed, *predictions.values()):
                valid &= np.isfinite(values)
            rows.append([(_rho(x, observed, valid), np.abs(x[valid]-observed[valid]).mean())
                         for x in predictions.values()])
        values = np.asarray(rows)
        finite = np.isfinite(values[:, :, 0]).all(axis=1)
        for i, key in enumerate(scores):
            scores[key][metric+"_rho"] = float(values[finite, i, 0].mean())
            scores[key][metric+"_n"] = int(finite.sum())
            scores[key][metric+"_mae"] = float(values[:, i, 1].mean())
    for row in scores.values():
        row["mean_rho"] = (row["plddt_rho"] + row["pae_rho"]) / 2
    best = max(folders, key=lambda key: scores[key]["mean_rho"])
    return {"selected_lambda": int(best)/100, "checkpoint": str(folders[best]), "validation": scores}


if __name__ == "__main__":
    import sys
    report = json.dumps(select(sys.argv[1:]) if sys.argv[1:] else select(), indent=2, allow_nan=False)
    Path("logs/direct_af3_confidence_selection.json").write_text(report + "\n")
    print(report)
