import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const viewerRoot = resolve(import.meta.dirname, '..');
const projectRoot = resolve(viewerRoot, '..');
const dataRoot = join(viewerRoot, 'public', 'data');
const modelsRoot = join(dataRoot, 'models');
await mkdir(modelsRoot, { recursive: true });

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

function csvRows(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (!header) return [];
  const keys = header.split(',');
  return lines.filter(Boolean).map((line) => Object.fromEntries(line.split(',').map((value, index) => {
    const number = Number(value);
    return [keys[index], value !== '' && Number.isFinite(number) ? number : value];
  })));
}

async function rebuildModel(id) {
  const modelRoot = join(modelsRoot, id);
  const proteinsRoot = join(modelRoot, 'proteins');
  if (!(await exists(proteinsRoot))) return null;
  const files = (await readdir(proteinsRoot)).filter((name) => name.endsWith('.json')).sort();
  if (!files.length) return null;
  const proteins = [];
  for (const file of files) {
    const payload = JSON.parse(await readFile(join(proteinsRoot, file), 'utf8'));
    proteins.push({ id: payload.id, length: payload.length, samples: payload.samples, metrics: payload.metrics });
  }
  const separator = id.lastIndexOf('--');
  const modelId = separator < 0 ? id : id.slice(0, separator);
  const checkpoint = separator < 0 ? 'best' : id.slice(separator + 2);
  const summarySuffix = checkpoint === 'best' ? '' : `_${checkpoint}`;
  const summaryPath = join(projectRoot, 'runs', modelId, `evaluation_summary${summarySuffix}.csv`);
  const summary = await exists(summaryPath) ? csvRows(await readFile(summaryPath, 'utf8')) : [];
  const indexPath = join(modelRoot, 'index.json');
  const existing = await exists(indexPath) ? JSON.parse(await readFile(indexPath, 'utf8')) : {};
  await writeFile(indexPath, JSON.stringify({
    ...existing,
    schema_version: 1,
    proteins,
    summary: await exists(summaryPath) ? summary : existing.summary ?? [],
    ...(existing.training_losses ? { training_losses: existing.training_losses } : {}),
  }));
  const weightsPath = join(projectRoot, 'runs', modelId, 'last_params.msgpack');
  const updatedAt = await exists(weightsPath) ? (await stat(weightsPath)).mtimeMs : 0;
  return { modelId, checkpoint, base: `/data/models/${id}`, architecture: existing.model_configuration?.architecture,
    evaluatedProteins: proteins.length, updatedAt };
}

const grouped = new Map();
if (await exists(modelsRoot)) {
  for (const entry of (await readdir(modelsRoot, { withFileTypes: true }))) {
    if (!entry.isDirectory()) continue;
    const dataset = await rebuildModel(entry.name);
    if (!dataset) continue;
    if (!grouped.has(dataset.modelId)) grouped.set(dataset.modelId, []);
    grouped.get(dataset.modelId).push({
      id: dataset.checkpoint,
      label: dataset.checkpoint.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
      base: dataset.base, architecture: dataset.architecture, evaluatedProteins: dataset.evaluatedProteins, updatedAt: dataset.updatedAt,
    });
  }
}

const models = [...grouped.entries()].map(([id, checkpoints]) => {
  checkpoints.sort((left, right) => left.id.startsWith("validation_") && right.id.startsWith("test_") ? -1 : right.id.startsWith("validation_") && left.id.startsWith("test_") ? 1 : left.id === 'best' ? -1 : right.id === 'best' ? 1 : left.id.localeCompare(right.id));
  return { id, label: id, base: checkpoints[0].base, architecture: checkpoints[0].architecture, evaluatedProteins: checkpoints[0].evaluatedProteins, updatedAt: checkpoints[0].updatedAt, checkpoints };
});

const legacyIndexPath = join(dataRoot, 'index.json');
if (await exists(legacyIndexPath)) {
  const legacy = JSON.parse(await readFile(legacyIndexPath, 'utf8'));
  const legacyRun = legacy.run_label && join(projectRoot, 'runs', legacy.run_label);
  if (legacyRun && await exists(legacyRun) && await exists(join(dataRoot, 'proteins'))) {
    models.push({ id: `legacy:${legacy.run_label}`, label: legacy.run_label, base: '/data' });
  }
}

const architectureNames = {
  direct_af3_otd: 'Direct AF3',
  minimal_otd: 'Minimal OTD',
  simple_otd: 'Simple OTD',
};

// Include runs with split-specific summaries but no 3D export.
const runs = join(projectRoot, 'runs');
for (const id of await exists(runs) ? await readdir(runs) : []) {
  const root = join(runs, id);
  if (models.some(model => model.id === id) || !await exists(join(root, 'best_validation.json'))) continue;
  const configPath = join(root, 'training_config.json');
  if (!await exists(configPath)) continue;
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  if (!Object.hasOwn(architectureNames, config.architecture)) continue;
  const best = JSON.parse(await readFile(join(root, 'best_validation.json'), 'utf8'));
  const evaluations = [];
  for (const split of ['validation', 'test']) {
    const dir = join(root, split + '_evaluations');
    if (!await exists(dir)) continue;
    for (const entry of (await readdir(dir)).sort()) {
      const path = join(dir, entry, 'confidence_summary.json');
      if (!await exists(path)) continue;
      const { proteins, plddt, pae } = JSON.parse(await readFile(path, 'utf8'));
      evaluations.push({ split, entry, proteins, plddt, pae });
    }
  }
  models.push({ id, label: id, bestEpoch: best.epoch, evaluations });
}
// Keep epoch data independent of the selected evaluation split, including live runs.
for (const model of models) {
  const root = join(runs, model.id);
  const log = join(root, 'train_log.csv');
  const configPath = join(root, 'training_config.json');
  if (!await exists(log) || !await exists(configPath)) continue;
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  if (!Object.hasOwn(architectureNames, config.architecture)) continue;
  const keys = ['architecture', 'parameter_count', 'hidden_dim', 'node_dim', 'edge_dim', 'flow_steps',
    'otd_latent_dim', 'local_otd_latent_dim', 'regional_heads', 'training_samples',
    'validation_samples', 'epochs', 'learning_rate', 'seed', 'coordinate_es_family_weights',
    'lambda_coordinate_score', 'lambda_backbone_geometry', 'lambda_confidence', 'confidence_rank_only'];
  const metrics = ['scoring_objective', 'weighted_coordinate_score', 'weighted_backbone_geometry',
    'weighted_confidence', 'peptide_cn_mae', 'ca_link_mae', 'rms_spread',
    'confidence_local_mae_scaled', 'confidence_local_rank', 'confidence_pae_mae_scaled', 'confidence_pae_rank'];
  const columns = ['epoch', 'learning_rate', ...metrics, ...metrics.map(key => 'validation_' + key)];
  const history = csvRows(await readFile(log, 'utf8'))
    .filter(row => Number.isFinite(row.validation_scoring_objective))
    .map(row => Object.fromEntries(columns.filter(key => Number.isFinite(row[key])).map(key => [key, row[key]])));
  model.training = { config: Object.fromEntries(keys.map(key => [key, config[key]])), history };
  const weight = config.lambda_confidence || 0;
  model.label = architectureNames[config.architecture] +
    (config.confidence_rank_only ? ' · Ranking only ' + weight.toFixed(2) : weight ? ' · Confidence ' + weight.toFixed(2) : ' · Baseline');
}
models.sort((left, right) => left.label.localeCompare(right.label));
await writeFile(join(modelsRoot, 'index.json'), JSON.stringify({ schema_version: 1, models }));
console.log(`catalogued ${models.length} model${models.length === 1 ? '' : 's'}`);
