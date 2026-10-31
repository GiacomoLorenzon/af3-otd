# AF3 post-hoc OTD

This repository trains one post-hoc uncertainty model for AlphaFold 3 backbone
structures. The deterministic AF3 prediction and its single/pair embeddings
condition an Optimal Transport Dropout (OTD) flow, which produces an ensemble
of rigid per-residue N-CA-C-O transforms in exact N-CA-C frames.

## Current model

The tracked experiment repeats
`backbone_ncco_paircorr_d8_sharedmode_r8_cascade_w1_32to352_full_pae4_marginal1_lddt0p4_marginal0p1_bestpaemacro_k24_e30_lr1e4_s0`
from a fresh random initialisation, preserving its architecture, seed and
training schedule while adding dependency-targeted residual scores:

- residue MLP with a two-layer, 16-channel pair CNN;
- 256 hidden features and 64 latent features;
- two-layer local-frame decoder with multiplicative OTD neuron masks;
- optional directional pair-message branch that propagates stochastic decoder
  features between residues and models pair-dependent transform covariance;
- uncentred residual ensembles;
- the baseline global/local PAE cascade and marginal PAE CRPS;
- the baseline global/local soft-lDDT cascade and marginal soft-lDDT CRPS;
- joint backbone-residual Energy Score weight `1`;
- two-residue residual Energy Score weight `1`, equally balanced over sequence
  lags `1`, `4`, `16` and up to eight nonlocal AF3-reference contacts within
  15 Angstrom per residue;
- no coordinate or kinetic penalty in the optimisation objective.

There is deliberately no configuration catalogue. Every run records its
resolved arguments in `training_config.json`, beside its checkpoints.

The optimisation objective is:

```text
loss = 2 * global_pae_es + 2 * mean_local_pae_es + marginal_pae_crps
     + 0.2 * global_soft_lddt_es + 0.2 * mean_local_soft_lddt_es
     + 0.1 * marginal_soft_lddt_crps
     + joint_backbone_residual_es + dependency_targeted_edge_residual_es
```

The edge sets are selected only from sequence indices and the AF3 reference,
never from the experimental target. Each edge jointly scores the two local
C-alpha residual vectors; averaging first within each edge family prevents the
dense contact family from dominating the three sequence-lag families.

The soft-lDDT term jointly scores the complete residue-by-threshold profile,
using a masked Euclidean distance normalised by the square root of its valid
dimension. Its marginal CRPS remains recorded as a diagnostic. The geometry
term scores all 16 cross-atom distances for valid consecutive
residues. Chain topology and N/CA/C/O availability are masked independently.
The PAE term similarly scores the complete valid directional matrix jointly,
while retaining its former macro marginal CRPS as a diagnostic.
Validation additionally records peptide C-N and C-alpha link MAE. The flow
kinetic action is retained as a diagnostic only.

## Layout

```text
src/af3_otd/
  losses/    current proper scoring rules
  model/     current AF3-conditioned OTD model
  io/        data loading, notebook support and plots
  training/  training, evaluation and sampling entry point
  geometry/  frames, proxies, projections and structural metrics
workflows/   AF3 setup/inference and dataset preparation
runs/        experiment artefacts (kept temporarily)
```

The three notebooks are retained at the repository root.

## Environment

```bash
uv venv --python 3.13 .venv313
uv pip install --python .venv313/bin/python -e '.[postprocess]'
```

## AlphaFold 3 inference

Obtain the AF3 parameters and databases according to the upstream licence,
then build and run the official container:

```bash
bash workflows/setup_alphafold3.sh
AF3_MODEL_DIR=/path/to/models \
AF3_DATABASE_DIR=/path/to/databases \
bash workflows/run_alphafold3.sh data/af3_inputs data/af3_outputs
```

`external/alphafold3` is an ignored checkout of the official repository; no
third-party source is duplicated in this repository.

## Training

The current experiment is declared once as `RUN` in
`src/af3_otd/training/run.py`. Launch it without a configuration layer:

```bash
PYTHONPATH=src .venv313/bin/python -m af3_otd.training
```

The architecture, local-frame uncentred decoder and the three loss weights are
fixed in the training entry point. `ModelConfig` and `RunConfig` contain the
few experiment settings that remain intentionally editable.

Use `evaluate.ipynb` for held-out calibration and correlation analysis.

## Tests

```bash
PYTHONPATH=src .venv313/bin/python -m pytest -q tests
```
