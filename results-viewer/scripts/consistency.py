"""Compute per-protein inspection data from saved backbone samples."""
import sys

import numpy as np
from export_run import PROJECT_ROOT, safe_json

sys.path.insert(0, str(PROJECT_ROOT / "src"))
from af3_otd.geometry.evaluation import backbone_es_observable_terms, _rho, _pearson


def describe(d, f, valid):
    indices = np.flatnonzero(valid)
    shown = indices
    if len(indices) > 2500:
        shown = np.random.default_rng(42).choice(indices, 2500, replace=False)
    return dict(count=len(indices), rho=_rho(d, f, valid), pearson=_pearson(d, f, valid),
                indices=shown.tolist(), x=d.flat[shown].tolist(), y=f.flat[shown].tolist())


def inspect(path):
    with np.load(path) as a:
        (d, f, valid), (pd, pf, pairs) = backbone_es_observable_terms(
            a["backbone_samples"], a["backbone_pred"], a["backbone_true"],
            a["backbone_atom_mask"], backend="cpu")
    # Average the four distance thresholds within each supported residue.
    def profile(values):
        return np.where(valid, values, 0).sum(axis=-1) / valid.sum(axis=-1).clip(min=1)

    support = valid.any(axis=-1)
    d, f = profile(d), profile(f)
    np.fill_diagonal(pairs, False)
    stride = max(1, int(np.ceil(len(pd) / 192)))

    def matrix(values):
        return np.where(pairs, values, np.nan)[::stride, ::stride].astype(float).round(4).tolist()

    return dict(residue=describe(d, f, support), pair=describe(pd, pf, pairs),
                profiles=dict(residue_dispersion=np.where(support, d, np.nan).tolist(),
                              residue_fit_error=np.where(support, f, np.nan).tolist()),
                matrices=dict(pair_dispersion=matrix(pd), pair_fit_error=matrix(pf)))


if __name__ == "__main__":
    print(safe_json(inspect(sys.argv[1])))
