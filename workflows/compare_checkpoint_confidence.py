"""Matched pLDDT/PAE ranking and calibration against experimental structures."""
import csv
import json
from pathlib import Path
import numpy as np
from af3_otd.geometry.confidence import ca_lddt_error_profile, backbone_pae_matrix
from af3_otd.geometry.evaluation import _af3_confidence, _mean_backbone_pae_af3, _rho, _pearson, backbone_pae_error


def compare(directory):
    directory = Path(directory)
    manifest = list(csv.DictReader((directory / "manifest.csv").open()))
    rows = []
    artifacts = directory / "confidence_artifacts"
    artifacts.mkdir(exist_ok=True)
    for index, row in enumerate(manifest):
        protein = row["protein_id"]
        with np.load(directory / "samples" / f"00_{protein}.npz") as data:
            samples = data["coordinate_samples"]
            predicted, truth = data["x_pred"], data["x_true"]
            backbone, reference, target = data["backbone_samples"], data["backbone_pred"], data["backbone_true"]
            mask = data["backbone_atom_mask"]
        native_plddt, native_pae = _af3_confidence(row, protein)
        observed_error, valid = ca_lddt_error_profile(predicted, truth, mask=mask[:, 1])
        sample_errors, sample_valid = ca_lddt_error_profile(predicted, samples, mask=mask[:, 1])
        otd_plddt = 100 * (1 - sample_errors.mean(axis=0))
        observed_plddt = 100 * (1 - observed_error)
        valid &= sample_valid.all(axis=0)
        observed_pae, pair_valid = backbone_pae_error(reference, target, mask, return_support=True)
        otd_pae = _mean_backbone_pae_af3(backbone, reference, mask)
        record = {"protein_id": protein, "length": len(predicted), "samples": len(samples)}
        values = {"plddt": (native_plddt, otd_plddt, observed_plddt, valid),
                  "pae": (native_pae, otd_pae, observed_pae, pair_valid)}
        for metric, (af3, otd, observed, support) in values.items():
            support = support & np.isfinite(af3) & np.isfinite(otd) & np.isfinite(observed)
            record[f"{metric}_count"] = int(support.sum())
            record[f"{metric}_observed_mean"] = float(observed[support].mean())
            for name, estimate in (("af3", af3), ("otd", otd)):
                error = estimate[support] - observed[support]
                prefix = f"{name}_{metric}"
                record[prefix + "_rho"] = _rho(estimate, observed, support)
                record[prefix + "_pearson"] = _pearson(estimate, observed, support)
                record[prefix + "_mae"] = float(np.abs(error).mean())
                record[prefix + "_mse"] = float(np.square(error).mean())
                record[prefix + "_bias"] = float(error.mean())
                record[prefix + "_mean"] = float(estimate[support].mean())
        rows.append(record)
        np.savez_compressed(artifacts / f"{protein}.npz", af3_plddt=native_plddt,
                            otd_plddt=otd_plddt, observed_plddt=observed_plddt, residue_mask=valid,
                            af3_pae=native_pae, otd_pae=otd_pae, observed_pae=observed_pae, pair_mask=pair_valid)
        with (directory / "confidence_per_protein.csv").open("w") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
        print(f"confidence {index + 1}/{len(manifest)} {protein}", flush=True)
    summary = {"proteins": len(rows), "aggregation": "equal protein weight; paired bootstrap over proteins, 2000 replicates",
               "plddt_target": "C-alpha lDDT, experimental contacts; 0-100",
               "pae_target": "N-CA-C-frame aligned C-alpha error in Angstrom; OTD uses AF3 bin centres"}
    rng = np.random.default_rng(42)
    for metric in ("plddt", "pae"):
        summary[metric] = {}
        for name in ("af3", "otd"):
            summary[metric][name] = {stat: float(np.nanmean([r[f"{name}_{metric}_{stat}"] for r in rows]))
                                   for stat in ("rho", "pearson", "mae", "bias", "mean")}
            summary[metric][name]["rmse"] = float(np.sqrt(np.mean([r[f"{name}_{metric}_mse"] for r in rows])))
        for stat in ("rho", "mae"):
            delta = np.asarray([r[f"otd_{metric}_{stat}"] - r[f"af3_{metric}_{stat}"] for r in rows])
            delta = delta[np.isfinite(delta)]
            boot = delta[rng.integers(len(delta), size=(2000, len(delta)))].mean(axis=1)
            summary[metric]["otd_minus_af3_" + stat] = {"mean": float(delta.mean()),
                "ci95": np.quantile(boot, [0.025, 0.975]).tolist(), "proteins": len(delta)}
    (directory / "confidence_summary.json").write_text(json.dumps(summary, indent=2))
    return summary


if __name__ == "__main__":
    import sys
    print(json.dumps(compare(Path(sys.argv[1])), indent=2))
