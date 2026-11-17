import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const viewerRoot = resolve(import.meta.dirname, '..');
const projectRoot = resolve(viewerRoot, '..');
const dataRoot = join(viewerRoot, 'public', 'data');
const modelsRoot = join(dataRoot, 'models');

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
    schema_version: 1,
    proteins,
    summary,
    ...(existing.training_losses ? { training_losses: existing.training_losses } : {}),
  }));
  return { modelId, checkpoint, base: `/data/models/${id}` };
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
      base: dataset.base,
    });
  }
}

const models = [...grouped.entries()].map(([id, checkpoints]) => {
  checkpoints.sort((left, right) => left.id === 'best' ? -1 : right.id === 'best' ? 1 : left.id.localeCompare(right.id));
  return { id, label: id, base: checkpoints[0].base, checkpoints };
});

const legacyIndexPath = join(dataRoot, 'index.json');
if (await exists(legacyIndexPath)) {
  const legacy = JSON.parse(await readFile(legacyIndexPath, 'utf8'));
  const legacyRun = legacy.run_label && join(projectRoot, 'runs', legacy.run_label);
  if (legacyRun && await exists(legacyRun) && await exists(join(dataRoot, 'proteins'))) {
    models.push({ id: `legacy:${legacy.run_label}`, label: legacy.run_label, base: '/data' });
  }
}

models.sort((left, right) => left.label.localeCompare(right.label));
await writeFile(join(modelsRoot, 'index.json'), JSON.stringify({ schema_version: 1, models }));
console.log(`catalogued ${models.length} model${models.length === 1 ? '' : 's'}`);
