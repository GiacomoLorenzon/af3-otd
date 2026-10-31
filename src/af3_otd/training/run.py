"""Training and sampling for the single supported OTD-AF3 model."""

from __future__ import annotations

import csv
import json
import shutil
import sys
from dataclasses import asdict, dataclass
from pathlib import Path


from af3_otd.cuda import configure_cuda_toolkit

CUDA_TOOLKIT = configure_cuda_toolkit()

import jax
import jax.numpy as jnp
import numpy as np
import optax
from flax import serialization
from rich.console import Console
from rich.progress import (
    BarColumn,
    MofNCompleteColumn,
    Progress,
    TextColumn,
    TimeElapsedColumn,
    TimeRemainingColumn,
)

from af3_otd.io.data import load_row, read_manifest
from af3_otd.losses import backbone_geometry_crps, joint_backbone_lddt_energy_score, joint_backbone_pae_energy_score, joint_pae_energy_score, joint_soft_lddt_energy_score
from af3_otd.model import init_params, sample_backbone_residuals, sample_residuals

ARRAY_KEYS = (
    "single",
    "pair",
    "x_pred",
    "residual",
    "mask",
    "backbone_mask",
    "backbone_pred",
    "backbone_residual",
    "backbone_atom_mask",
)


@dataclass(frozen=True)
class ModelConfig:
    hidden_dim: int = 256
    latent_dim: int = 64
    decoder_layers: int = 2
    flow_width: int = 64
    flow_depth: int = 1
    flow_steps: int = 8
    pair_cnn_channels: int = 16
    pair_cnn_layers: int = 2
    pair_pointwise: bool = False
    pair_masked_convolution: bool = False
    pair_pooling_heads: int = 0
    pair_rich_initial_scale: float = 0.0
    pair_stochastic_dim: int = 0
    pair_stochastic_initial_scale: float = 0.0
    pair_correlation_dim: int = 0
    pair_correlation_heads: int = 1
    pair_correlation_initial_scale: float = 0.0
    pair_correlation_value_initial_scale: float = 0.0
    pair_message_passing: bool = False
    pair_message_initial_scale: float = 0.1
    dropout_probability: float = 0.5
    dropout_temperature: float = 1.0
    global_dropout_fraction: float = 0.0
    shared_mode_rank: int = 0
    shared_mode_initial_scale: float = 0.01
    stochastic_pair_masks: bool = False
    pair_mask_probability: float = 0.5
    pair_mask_temperature: float = 1.0
    backbone_atoms: int = 4


@dataclass(frozen=True)
class RunConfig:
    manifest: Path = Path(
        "runs/backbone_ncco_paircorr_d64_jointlddt1_jointpae0p1_"
        "macropaecrps0p25_h1024_z64_f256x2_pc32x3_d4_k24_e40_lr1e4_s0/manifest.csv"
    )
    output_dir: Path = Path("runs/pairmlp_ax2_msg_corr1")
    model: ModelConfig = ModelConfig(
        hidden_dim=1024,
        latent_dim=64,
        decoder_layers=4,
        flow_width=256,
        flow_depth=2,
        pair_cnn_channels=32,
        pair_cnn_layers=3,
        pair_pointwise=True,
        pair_masked_convolution=False,
        pair_pooling_heads=2,
        pair_rich_initial_scale=0.01,
        pair_stochastic_dim=0,
        pair_stochastic_initial_scale=0.0,
        pair_correlation_dim=64,
        pair_correlation_heads=1,
        pair_correlation_initial_scale=0.01,
        pair_correlation_value_initial_scale=0.01,
        pair_message_passing=True,
        pair_message_initial_scale=0.01,
        shared_mode_rank=0,
        shared_mode_initial_scale=0.01,
        backbone_atoms=4,
    )
    epochs: int = 50
    training_samples: int = 24
    evaluation_samples: int = 128
    validation_samples: int = 128
    validation_seed: int = 0
    pad_to: int = 384
    learning_rate: float = 1e-4
    learning_rate_decay_epochs: tuple[int, ...] = (25, 35)
    learning_rate_decay: float = 0.3
    lambda_joint_pae_es: float = 0.1
    lambda_pair_pae_crps: float = 0.25
    lambda_backbone_geometry: float = 1.0
    lambda_kinetic: float = 1e-3
    lambda_global_lddt_crps: float = 0.1
    lambda_residue_lddt_crps: float = 0.1
    lambda_log_lddt_crps: float = 0.0
    boundary_augmentation_probability: float = 0.0
    boundary_augmentation_max_trim: int = 8
    evaluate_test: bool = True
    seed: int = 0
    initial_checkpoint: Path | None = None
    freeze_warm_started_base: bool = False


# This is the experiment. Change this object deliberately rather than building a
# second configuration language around it.
RUN = RunConfig()


def _batch(item):
    return {name: jnp.asarray(item[name])[None] for name in ARRAY_KEYS}


def _augment_boundaries(batch, key, probability, max_trim):
    """Create artificial sequence boundaries without changing the target."""
    if probability <= 0.0 or max_trim <= 0:
        return batch
    gate_key, trim_key = jax.random.split(key)
    batch_size, padded_length = batch["mask"].shape
    apply = jax.random.bernoulli(gate_key, probability, (batch_size,))
    trims = jax.random.randint(
        trim_key, (batch_size, 2), 0, max_trim + 1
    )
    lengths = batch["mask"].sum(axis=1)
    left, right = trims[:, 0], trims[:, 1]
    safe = apply & (lengths - left - right >= 8)
    left = jnp.where(safe, left, 0)
    right = jnp.where(safe, right, 0)
    index = jnp.arange(padded_length)[None]
    augmented_mask = batch["mask"] & (index >= left[:, None]) & (
        index < (lengths - right)[:, None]
    )
    augmented = dict(batch)
    augmented["mask"] = augmented_mask
    augmented["backbone_atom_mask"] = (
        batch["backbone_atom_mask"] & augmented_mask[..., None]
    )
    augmented["backbone_mask"] = (
        batch["backbone_mask"]
        & augmented_mask[:, :-1]
        & augmented_mask[:, 1:]
    )
    return augmented


def _sample(parameters, batch, key, count, model):
    sampler = sample_backbone_residuals if model.backbone_atoms == 4 else sample_residuals
    return sampler(
        parameters, batch, key, num_samples=count, latent_dim=model.latent_dim,
        flow_width=model.flow_width, flow_depth=model.flow_depth,
        flow_steps=model.flow_steps, dropout_probability=model.dropout_probability,
        dropout_temperature=model.dropout_temperature,
        global_dropout_fraction=model.global_dropout_fraction,
        shared_mode_rank=model.shared_mode_rank,
        shared_mode_initial_scale=model.shared_mode_initial_scale,
        stochastic_pair_masks=model.stochastic_pair_masks,
        pair_mask_probability=model.pair_mask_probability,
        pair_mask_temperature=model.pair_mask_temperature,
        pair_masked_convolution=model.pair_masked_convolution,
    )


def objective(
    parameters,
    batch,
    key,
    count,
    model,
    lambda_joint_pae_es=0.1,
    lambda_pair_pae_crps=0.0,
    lambda_backbone_geometry=0.0,
    lambda_kinetic=0.0,
    lambda_global_lddt_crps=0.0,
    lambda_residue_lddt_crps=0.0,
    lambda_log_lddt_crps=0.0,
):
    """Joint soft-lDDT profile and full directional PAE objective."""
    residuals, _, kinetic = _sample(parameters, batch, key, count, model)
    if model.backbone_atoms == 4:
        backbone_residuals = residuals
        residuals = backbone_residuals[..., 1, :]
    else:
        backbone_residuals = None
    target, reference, mask = batch["residual"], batch["x_pred"], batch["mask"]
    if backbone_residuals is not None:
        lddt, lddt_metrics = joint_backbone_lddt_energy_score(
            backbone_residuals,
            batch["backbone_residual"],
            batch["backbone_pred"],
            batch["backbone_atom_mask"],
        )
    else:
        lddt, lddt_metrics = joint_soft_lddt_energy_score(
            residuals, target, mask, reference
        )
    if backbone_residuals is not None:
        pae, pae_metrics = joint_backbone_pae_energy_score(
            backbone_residuals, batch["backbone_residual"],
            batch["backbone_pred"], batch["backbone_atom_mask"],
        )
    else:
        pae, pae_metrics = joint_pae_energy_score(
            residuals, target, reference, mask,
            backbone_mask=batch["backbone_mask"],
        )
    macro_pae = pae_metrics["pair_pae_crps"]
    marginal_lddt = lddt_metrics["soft_lddt_crps"]
    global_lddt = lddt_metrics["global_soft_lddt_crps"]
    log_lddt = lddt_metrics["log_soft_lddt_crps"]
    if backbone_residuals is not None:
        geometry, geometry_metrics = backbone_geometry_crps(
            backbone_residuals,
            batch["backbone_residual"],
            batch["backbone_pred"],
            batch["backbone_atom_mask"],
            batch["backbone_mask"],
        )
    else:
        geometry = jnp.asarray(0.0)
        geometry_metrics = {}
    loss = (
        lddt
        + lambda_joint_pae_es * pae
        + lambda_pair_pae_crps * macro_pae
        + lambda_backbone_geometry * geometry
        + lambda_kinetic * kinetic
        + lambda_global_lddt_crps * global_lddt
        + lambda_residue_lddt_crps * marginal_lddt
        + lambda_log_lddt_crps * log_lddt
    )
    metrics = {
        "total": loss,
        "energy_score": lddt,
        "scoring_objective": loss,
        "kinetic": kinetic,
        **lddt_metrics,
        **pae_metrics,
        **geometry_metrics,
    }
    return loss, metrics


def _initialise(model, item, key):
    return init_params(
        key,
        single_dim=item["single"].shape[-1],
        pair_dim=item["pair"].shape[-1],
        **asdict(model),
    )


def _warm_start(parameters, checkpoint):
    """Restore every compatible top-level baseline subtree."""
    state = serialization.msgpack_restore(Path(checkpoint).read_bytes())
    state.pop("velocity_context_1", None)
    state.pop("velocity_context_2", None)
    restored = dict(parameters)
    loaded = []
    for name, value in parameters.items():
        if name not in state:
            continue
        try:
            restored[name] = serialization.from_state_dict(value, state[name])
        except (ValueError, TypeError) as error:
            raise ValueError(
                f"warm-start parameter {name!r} is incompatible with {checkpoint}"
            ) from error
        loaded.append(name)
    required = {
        "dropout", "mlp_encoder", "decoder_mlp", "output",
        "pair_cnn", "pair_fuse",
    }
    missing = required.difference(loaded)
    if missing:
        raise ValueError(f"warm-start checkpoint is missing baseline parameters: {missing}")
    return restored, tuple(loaded)


def _split_manifest(path):
    splits = {name: [] for name in ("train", "validation", "test")}
    for row in read_manifest(path):
        splits[row["split"]].append(row)
    if any(not rows for rows in splits.values()):
        raise ValueError("manifest must contain train, validation and test proteins")
    return splits


def _load(row, pad_to):
    return load_row(row, pad_to, include_pair_features=True)


def _evaluate(parameters, rows, key, count, config, progress=None, task=None):
    compiled = jax.jit(objective, static_argnums=(3, 4))
    results = []
    for row in rows:
        try:
            item = _load(row, config.pad_to)
        except Exception as error:
            print(f"skip {row['protein_id']}: {error}", flush=True)
            if progress is not None:
                progress.advance(task)
            continue
        key, sample_key = jax.random.split(key)
        _, metrics = compiled(
            parameters,
            _batch(item),
            sample_key,
            count,
            config.model,
            config.lambda_joint_pae_es,
            config.lambda_pair_pae_crps,
            config.lambda_backbone_geometry,
            config.lambda_kinetic,
            config.lambda_global_lddt_crps,
            config.lambda_residue_lddt_crps,
            config.lambda_log_lddt_crps,
        )
        results.append(
            {
                "protein_id": row["protein_id"],
                **jax.tree.map(float, jax.device_get(metrics)),
            }
        )
        if progress is not None:
            progress.advance(task)
    return results, key


def _save_samples(parameters, rows, directory, key, count, config):
    directory.mkdir(exist_ok=True)
    for index, row in enumerate(rows):
        item = _load(row, config.pad_to)
        key, sample_key = jax.random.split(key)
        residuals, coordinates, _ = _sample(
            parameters, _batch(item), sample_key, count, config.model
        )
        length = item["length"]
        backbone = config.model.backbone_atoms == 4
        ca_residuals = residuals[..., 1, :] if backbone else residuals
        ca_coordinates = coordinates[..., 1, :] if backbone else coordinates
        extra = ({
            "backbone_residual_samples": np.asarray(residuals[0, :, :length]),
            "backbone_samples": np.asarray(coordinates[0, :, :length]),
            "backbone_pred": np.asarray(item["backbone_pred"][:length]),
            "backbone_true": np.asarray(item["backbone_true"][:length]),
            "backbone_atom_mask": np.asarray(item["backbone_atom_mask"][:length]),
        } if backbone else {})
        np.savez_compressed(
            directory / f"{index:02d}_{row['protein_id']}.npz",
            residual_samples=np.asarray(ca_residuals[0, :, :length]),
            coordinate_samples=np.asarray(ca_coordinates[0, :, :length]),
            target_residual=np.asarray(item["residual"][:length]),
            x_pred=np.asarray(item["x_pred"][:length]),
            x_true=np.asarray(item["x_true"][:length]),
            **extra,
        )
    return key


def generate_test_samples(run_dir, count=128, checkpoint="best"):
    """Generate held-out ensembles after checkpoint selection."""
    run_dir = Path(run_dir)
    saved = json.loads((run_dir / "training_config.json").read_text())
    saved_model = saved.get("model", saved)
    model = ModelConfig(
        **{
            name: saved_model.get(name, 1 if name == "backbone_atoms" else default)
            for name, default in asdict(ModelConfig()).items()
        }
    )
    config = RunConfig(
        manifest=run_dir / "manifest.csv",
        output_dir=run_dir,
        model=model,
        evaluation_samples=count,
        pad_to=saved.get("pad_to", 384),
        seed=saved.get("seed", 0),
    )
    splits = _split_manifest(config.manifest)
    example = _load(splits["train"][0], config.pad_to)
    key, init_key = jax.random.split(jax.random.PRNGKey(config.seed))
    parameters = _initialise(model, example, init_key)
    state = serialization.msgpack_restore(
        (run_dir / f"{checkpoint}_params.msgpack").read_bytes()
    )
    state.pop("velocity_context_1", None)
    state.pop("velocity_context_2", None)
    parameters = serialization.from_state_dict(parameters, state)
    subdir = {
        "best": "samples",
        "best_pae_macro": "samples_pae_macro",
        "last": "samples_last",
    }[checkpoint]
    _save_samples(parameters, splits["test"], run_dir / subdir, key, count, config)


def _write_csv(path, rows):
    with path.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)


def train(config=RUN):
    """Run the single declared experiment."""
    console = Console()
    if config.output_dir.exists():
        raise FileExistsError(config.output_dir)
    console.print("[bold]OTD training[/bold] · preparing run")
    config.output_dir.mkdir(parents=True)
    shutil.copyfile(config.manifest, config.output_dir / "manifest.csv")
    recorded = asdict(config)
    recorded.update(recorded.pop("model"))
    recorded.update(
        lambda_lddt=1.0,
        lddt_score="joint_backbone_atom_threshold_profile_energy_score",
        lambda_joint=0.0,
        lambda_edge_residual_es=0.0,
        lambda_joint_pae_es=config.lambda_joint_pae_es,
        lambda_local_multiscale_pae_es=0.0,
        pae_es_windows=["full"],
        lambda_pair_crps=config.lambda_pair_pae_crps,
        lambda_global_pae_crps=0.0,
        pae_score="joint_directional_matrix_energy_score",
        lambda_backbone_geometry=config.lambda_backbone_geometry,
        lambda_kinetic=config.lambda_kinetic,
        pair_crps_scale=10.0,
        plddt_proxy_temperature=0.05,
        lambda_joint_lddt_es=1.0,
        lambda_local_multiscale_lddt_es=0.0,
        lddt_es_windows=["full"],
        lambda_soft_lddt_crps=config.lambda_residue_lddt_crps,
        lambda_global_lddt_crps=config.lambda_global_lddt_crps,
        lambda_log_lddt_crps=config.lambda_log_lddt_crps,
    )
    (config.output_dir / "training_config.json").write_text(
        json.dumps(recorded, indent=2, default=str) + "\n"
    )
    splits = _split_manifest(config.manifest)
    console.print("loading first training protein and initialising parameters…")
    key, init_key = jax.random.split(jax.random.PRNGKey(config.seed))
    parameters = _initialise(
        config.model, _load(splits["train"][0], config.pad_to), init_key
    )
    warm_started = ()
    if config.initial_checkpoint is not None:
        parameters, warm_started = _warm_start(
            parameters, config.initial_checkpoint
        )
    steps = len(splits["train"])
    rate = optax.piecewise_constant_schedule(
        config.learning_rate,
        {
            epoch * steps: config.learning_rate_decay
            for epoch in config.learning_rate_decay_epochs
        },
    )
    optimiser = optax.chain(
        optax.clip_by_global_norm(1), optax.adamw(rate, weight_decay=1e-5)
    )
    console.print("initialising optimiser state…")
    optimiser_state = optimiser.init(parameters)

    @jax.jit
    def step(parameters, optimiser_state, batch, key):
        augmentation_key, sample_key = jax.random.split(key)
        batch = _augment_boundaries(
            batch,
            augmentation_key,
            config.boundary_augmentation_probability,
            config.boundary_augmentation_max_trim,
        )
        (loss, metrics), gradient = jax.value_and_grad(objective, has_aux=True)(
            parameters,
            batch,
            sample_key,
            config.training_samples,
            config.model,
            config.lambda_joint_pae_es,
            config.lambda_pair_pae_crps,
            config.lambda_backbone_geometry,
            config.lambda_kinetic,
            config.lambda_global_lddt_crps,
            config.lambda_residue_lddt_crps,
            config.lambda_log_lddt_crps,
        )
        if config.freeze_warm_started_base:
            gradient = {
                name: (
                    jax.tree.map(jnp.zeros_like, value)
                    if name in warm_started else value
                )
                for name, value in gradient.items()
            }
        updates, optimiser_state = optimiser.update(
            gradient, optimiser_state, parameters
        )
        if config.freeze_warm_started_base:
            updates = {
                name: (
                    jax.tree.map(jnp.zeros_like, value)
                    if name in warm_started else value
                )
                for name, value in updates.items()
            }
        return optax.apply_updates(parameters, updates), optimiser_state, loss, metrics

    console.print("starting epochs…")
    count = sum(value.size for value in jax.tree.leaves(parameters))
    console.print(
        " · ".join(
            (
                f"parameters={count:,}",
                f"hidden={config.model.hidden_dim}",
                f"latent={config.model.latent_dim}",
                f"K={config.training_samples}",
                f"validation K={config.validation_samples}",
                f"learning rate={config.learning_rate:g}",
            )
        )
    )
    if warm_started:
        console.print(
            f"warm start={config.initial_checkpoint} · "
            f"frozen baseline={config.freeze_warm_started_base}"
        )
    progress = Progress(
        TextColumn("{task.description}"),
        BarColumn(),
        MofNCompleteColumn(),
        TimeElapsedColumn(),
        TimeRemainingColumn(),
        TextColumn("{task.fields[metrics]}"),
        console=console,
        disable=not console.is_terminal,
    )
    history, best_value, best_epoch, best_parameters = [], float("inf"), None, parameters
    best_pae_macro_value, best_pae_macro_epoch = -float("inf"), None
    best_pae_macro_parameters = parameters
    with progress:
        total = progress.add_task("epochs", total=config.epochs, metrics="")
        for epoch in range(1, config.epochs + 1):
            loading = progress.add_task(
                "proteins",
                total=len(splits["train"]) + len(splits["validation"]),
                metrics="",
            )
            training = []
            order = np.random.default_rng(config.seed + epoch).permutation(
                len(splits["train"])
            )
            for index in order:
                row = splits["train"][index]
                try:
                    item = _load(row, config.pad_to)
                except Exception as error:
                    console.print(f"skip {row['protein_id']}: {error}")
                    progress.advance(loading)
                    continue
                key, step_key = jax.random.split(key)
                parameters, optimiser_state, _, metrics = step(
                    parameters, optimiser_state, _batch(item), step_key
                )
                training.append(jax.tree.map(float, jax.device_get(metrics)))
                progress.advance(loading)
            validation, _ = _evaluate(
                parameters,
                splits["validation"],
                jax.random.fold_in(jax.random.PRNGKey(config.validation_seed), 173),
                config.validation_samples,
                config,
                progress,
                loading,
            )
            mean = lambda rows, name: float(np.mean([row[name] for row in rows]))
            names = set(training[0]) & set(validation[0]) - {"protein_id"}
            record = {
                "epoch": epoch,
                "learning_rate": float(rate((epoch - 1) * steps)),
            }  # type : ignore
            record.update({name: mean(training, name) for name in sorted(names)})
            record.update(
                {f"validation_{name}": mean(validation, name) for name in sorted(names)}
            )
            history.append(record)
            value = record["validation_scoring_objective"]
            if value < best_value:
                best_value = value
                best_epoch = epoch
                best_parameters = jax.tree.map(np.asarray, parameters)
            macro_value = record["validation_pae_macro_rho"]
            record["validation_pae_macro_selection"] = macro_value
            if macro_value > best_pae_macro_value:
                best_pae_macro_value = macro_value
                best_pae_macro_epoch = epoch
                best_pae_macro_parameters = jax.tree.map(np.asarray, parameters)
            gap = value - record["scoring_objective"]
            progress.update(
                total,
                advance=1,
                metrics=(
                    f"train objective {record['scoring_objective']:.4f} · "
                    f"validation {value:.4f} · gap {gap:+.4f} · best epoch {best_epoch}"
                    f" · best PAE macro epoch {best_pae_macro_epoch}"
                ),
            )
            progress.remove_task(loading)

    _write_csv(config.output_dir / "train_log.csv", history)
    (config.output_dir / "best_params.msgpack").write_bytes(
        serialization.to_bytes(best_parameters)
    )
    (config.output_dir / "best_pae_macro_params.msgpack").write_bytes(
        serialization.to_bytes(best_pae_macro_parameters)
    )
    (config.output_dir / "last_params.msgpack").write_bytes(
        serialization.to_bytes(jax.tree.map(np.asarray, parameters))
    )
    if config.evaluate_test:
        metrics, key = _evaluate(
            best_parameters, splits["test"], key, config.evaluation_samples, config
        )
        _write_csv(config.output_dir / "test_metrics.csv", metrics)
        last_metrics, key = _evaluate(
            parameters, splits["test"], key, config.evaluation_samples, config
        )
        _write_csv(config.output_dir / "test_metrics_last.csv", last_metrics)
        _save_samples(
            best_parameters,
            splits["test"],
            config.output_dir / "samples",
            key,
            config.evaluation_samples,
            config,
        )
        _save_samples(
            parameters,
            splits["test"],
            config.output_dir / "samples_last",
            key,
            config.evaluation_samples,
            config,
        )
        from af3_otd.geometry.evaluation import evaluate_run

        evaluate_run(
            config.output_dir,
            max_samples=config.evaluation_samples,
            backend="auto",
            save=True,
            sample_subdir="samples",
        )
        evaluate_run(
            config.output_dir,
            max_samples=config.evaluation_samples,
            backend="auto",
            save=True,
            sample_subdir="samples_last",
            output_suffix="last",
        )


def main():
    train()
