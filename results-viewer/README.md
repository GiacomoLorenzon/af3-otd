# OTD Structure Explorer

Local Mol*-based dashboard for model-agnostic OTD evaluation artifacts.

## Static research demo

The Pages build includes Confidence 0.20 at validation epoch 30. Its distribution
plots cover 128 validation proteins. The 3D viewer includes 7HTO, 7IBR, 7ZPE and
8RS7 plus six examples selected for higher Spearman correlations than AF3
on both pLDDT and pAE (9I37, 9OQK, 9QNP, 9Q1M, 9VP3 and 9S02).
This criterion holds for 22 of the 128 validation proteins. The ten examples
have precomputed consistency statistics. This is a validation snapshot.
It contains no model weights and does not run inference.

AlphaFold 3 outputs and adaptations are subject to the
[Output Terms of Use](public-demo/OUTPUT_TERMS_OF_USE.md) and
[binding notice](public-demo/Legally%20Binding%20Terms%20of%20Use.txt).
The viewer extracts backbone coordinates, summarizes confidence and displays
OTD ensemble means. See [Abramson et al., Nature (2024)](https://www.nature.com/articles/s41586-024-07487-w).

Build the committed demo from `results-viewer/` with Node 22.

```bash
npm ci
npm run build:demo
npm run preview -- --mode demo
```

Open `/af3-otd/` on the preview server. The Pages workflow builds the same
snapshot on pushes to main. To update the snapshot from the original local
run, use `npm run sync` followed by `npm run demo:refresh` in the research
environment. This needs the original saved samples and the Python environment.

## Workspaces

- **Home** introduces protein structure, ubiquitin and the two confidence metrics.

- **Dataset:** split counts, length/resolution statistics, search by protein ID,
  and an AF3 backbone viewer across the manifest. Evaluated proteins link to
  their OTD inspection.
- **Model:** configuration recorded by the selected run, weighted loss curves,
  and best/last aggregate validation metrics from the training log.
- **Protein inspection:** ensemble mean, pLDDT/error profiles and structures,
  pAE matrices, ensemble consistency, and per-protein evaluation scores.

The URL preserves the workspace, model, checkpoint, protein and selected
residue. Arrow keys, Home and End navigate the bottom tabs. Charts support
wheel zoom, rectangle zoom, toolbar panning and reset. Scatter/violin points
open the protein; histogram bins expose a list of protein links. Residue
profiles and matrix cells focus the corresponding residues in the 3D view.
Click or keyboard-activate an SVG model block to read its details. Validation metrics and evaluation-cohort correlations keep
separate labels and data sources. The demo retains full composition metadata;
AF3 structures are bundled for its representative proteins only.

New training runs generate test ensembles, evaluation CSV files and dashboard
arrays automatically at the end of training. For an older completed run, do
the evaluation once from the repository root:

```bash
PYTHONPATH=src .venv313/bin/python -m af3_otd.geometry.evaluation \
  runs/<run-directory> --max-samples 64 --backend gpu
```

Register every evaluated run that should appear in the model selector:

```bash
cd results-viewer
npm install
npm run ingest -- ../runs/<run-directory>
npm run dev
```

Running `npm run sync` makes the selector match the completed evaluations in
`runs/`: it imports new or changed runs and removes browser artifacts for runs
that were deleted or are no longer complete. This synchronization runs
automatically before `npm run dev` and `npm run build`. Ingestion only converts
saved arrays to browser-ready JSON and PDB files; it does not recompute pLDDT,
pAE or consistency metrics.

When running `npm run dev`, use **Refresh models** in the model picker to repeat
the same synchronization without restarting the server. The button is
intentionally unavailable in a static build because synchronization runs
Python and writes generated viewer data on the local machine.

Completed runs with only a `last` evaluation are supported as well. Runs that
contain separately evaluated `best` and `last` checkpoints expose a
checkpoint selector. Changing it updates all metrics, matrices and structures,
not just the headline scores.

The browser displays the saved ensemble-mean NCCO structure in Mol*. Legacy
C-alpha runs remain supported by the same artifact format.
