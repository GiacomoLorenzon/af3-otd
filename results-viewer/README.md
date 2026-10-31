# OTD Structure Explorer

Local Mol*-based dashboard for model-agnostic OTD evaluation artifacts.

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
PAE or consistency metrics.

When running `npm run dev`, use **Refresh models** in the model picker to repeat
the same synchronization without restarting the server. The button is
intentionally unavailable in a static build because synchronization runs
Python and writes generated viewer data on the local machine.

Runs that contain separately evaluated `best` and `last` checkpoints expose a
checkpoint selector. Changing it updates all metrics, matrices and structures,
not just the headline scores.

The browser displays the saved ensemble-mean NCCO structure in Mol*. Legacy
C-alpha runs remain supported by the same artifact format.
