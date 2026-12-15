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

- residue MLP with a pair CNN and mean row/column pooling;
- one-head directional stochastic pair correlation, with a small residual
  coupling scale and no pair-conditioned value modulation at initialisation;
- 256 hidden features and 64 latent features;
- two-layer local-frame decoder with multiplicative OTD neuron masks;
- optional directional pair-message branch that propagates stochastic decoder
  features between residues and models pair-dependent transform covariance;
- uncentred residual ensembles;
- the baseline global/local PAE cascade and marginal PAE CRPS;
- the baseline global/local soft-lDDT cascade and marginal soft-lDDT CRPS;
- one dimensionless, unbiased normalized Mehler-kernel score on the complete
  gauge-fixed backbone residual field. The resulting bounded characteristic
  Gaussian kernel contains all orders and has unit diagonal, with bandwidth
  controlled by `rho=0.5`;
- a fixed 2-Angstrom coordinate scale and the square root of the number of
  valid Cartesian coordinates normalize the kernel across protein lengths;
- a backbone-geometry MAE regularizer. Full-backbone Energy Score, soft-lDDT
  and PAE scores remain evaluation diagnostics.

There is deliberately no configuration catalogue. Every run records its
resolved arguments in `training_config.json`, beside its checkpoints.

The optimisation objective is:

```text
loss = mehler_kernel_score + backbone_geometry_mae
```

The Mehler score uses all distinct pairs of ensemble members as an unbiased
order-two U-statistic. The target-only kernel value is included so the loss has
its natural MMD zero; it changes neither gradients nor the optimum. Gauge
fixing removes global rigid motion before the kernel is evaluated.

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

## Small-set experiment with fixed peptide geometry

The 200/30/50 experiment uses the current sparse Transformer without input
encoders, with 16 protein-shared OTD channels and 8 independently transported
local channels per residue. Both source and neighbour local codes condition
the attention masks, and a learned innovation path reaches the decoder.

The internal-coordinate decoder changes phi/psi torsions while preserving AF3
bond lengths, valence angles and peptide omega. Carbonyl oxygen follows the
outgoing peptide plane. Prediction-only atom availability and sequence links
define connected segments; gaps start separate segment poses. These local
constraints do not enforce nonlocal steric exclusion.

Only multiscale coordinate ES is optimized: no confidence score, geometry
penalty or kinetic penalty is added. Geometry is constrained by construction.
The older 16-distance backbone MAE remains a diagnostic and can change with
valid torsion motion; C-N distances and complete peptide groups are the direct
checks of the decoder's chemical constraints.

```bash
PYTHONPATH=src:. .venv313/bin/python -m workflows.train_small_torsion_global_local
```

This starts a fresh 50-epoch run at constant learning rate 1e-5, with 16
training samples and 64 validation samples. The test split is disabled.
Resolved arguments and checkpoints live in
`runs/small_torsion_global16_local8_es_e50_lr1e5_s0`.

## Tests

```bash
PYTHONPATH=src .venv313/bin/python -m pytest -q tests
```

## Convex mask curriculum

`workflows.train_small_convex_masks_geometry10` starts from the deterministic
rigid-head checkpoint. Coordinates are `(1-alpha)*X_det + alpha*X_masks`.
The structural parameters remain frozen; only mask networks and OTD flows train.
Alpha advances through 0, 0.1, ..., 1, with one baseline epoch and five epochs
per subsequent stage. Each stage restores the preceding best checkpoint, starts
fresh optimizer state, and records its alpha in `training_config.json`.
Validation stops progression if coordinate accuracy worsens by more than 1%,
or backbone/C-N MAE rises by more than 0.005 A relative to alpha=0. These are
development tolerances, not evidence of statistical non-inferiority. Coordinate
interpolation does not preserve exact peptide geometry. Test stays disabled.

```bash
PYTHONPATH=src:. .venv313/bin/python -m workflows.train_small_convex_masks_geometry10
```
