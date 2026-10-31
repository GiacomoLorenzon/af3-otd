import { Viewer } from 'molstar/lib/apps/viewer/app';
import { Bond, StructureElement, Unit } from 'molstar/lib/mol-model/structure.js';
import { ColorThemeCategory } from 'molstar/lib/mol-theme/color/categories.js';
import 'molstar/build/viewer/molstar.css';
import './style.css';
import './font.css';

const $ = (selector) => document.querySelector(selector);
const state = { models: null, modelId: null, checkpointId: null, index: null, protein: null, viewers: {} };
let refreshStatusTimer = null;
const fmt = (value, digits = 3) => Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : '—';

function residueIndex(location) {
  let unit; let element;
  if (StructureElement.Location.is(location)) {
    ({ unit, element } = location);
  } else if (Bond.isLocation(location)) {
    unit = location.aUnit;
    element = unit.elements[location.aIndex];
  } else {
    return -1;
  }
  return Unit.isAtomic(unit) ? unit.model.atomicHierarchy.residueAtomSegments.index[element] : -1;
}

function af3ConfidenceColor(value) {
  if (value >= 90) return 0x0053d6;
  if (value >= 70) return 0x65cbf3;
  if (value >= 50) return 0xffdb13;
  return 0xff7d45;
}

function whiteRedErrorColor(value) {
  const t = Math.min(Math.max(Number(value), 0), 1);
  const red = 255;
  const green = Math.round(255 * (1 - t));
  const blue = Math.round(255 * (1 - t));
  return (red << 16) | (green << 8) | blue;
}

function residueThemeProvider(name, label, values, colorFor) {
  const factory = (_ctx, props) => ({
    factory,
    granularity: 'group',
    color: (location) => {
      const index = residueIndex(location);
      return index >= 0 && index < values.length ? colorFor(values[index]) : 0x999999;
    },
    props,
    description: label,
  });
  return {
    name, label, category: ColorThemeCategory.Misc, factory,
    getParams: () => ({}), defaultValues: {}, isApplicable: () => true,
  };
}

async function json(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Unable to load ${path}`);
  return response.json();
}

async function createViewer(id) {
  return Viewer.create(id, {
    layoutIsExpanded: false,
    layoutShowControls: false,
    layoutShowSequence: false,
    layoutShowLog: false,
    layoutShowLeftPanel: false,
    viewportShowExpand: false,
    viewportShowControls: false,
    viewportShowSettings: false,
    viewportShowSelectionMode: false,
    viewportShowAnimation: false,
    viewportBackgroundColor: '#eeeeea',
  });
}

async function setupViewers() {
  const [mean, confidence, error] = await Promise.all([
    createViewer('viewer'), createViewer('confidence-viewer'), createViewer('error-viewer'),
  ]);
  state.viewers = { mean, confidence, error };
  let synchronising = false;
  const link = (source, target) => source.plugin.canvas3d?.camera.changed.subscribe(() => {
    if (synchronising || !target.plugin.canvas3d) return;
    synchronising = true;
    target.plugin.canvas3d.camera.setState(source.plugin.canvas3d.camera.state, 0);
    synchronising = false;
  });
  link(confidence, error);
  link(error, confidence);
}

async function applyResidueTheme(viewer, provider) {
  const registry = viewer.plugin.representation.structure.themes.colorThemeRegistry;
  const existing = registry.get(provider.name);
  if (existing.name === provider.name) registry.remove(existing);
  registry.add(provider);
  const manager = viewer.plugin.managers.structure;
  await viewer.plugin.dataTransaction(async () => {
    for (const structure of manager.hierarchy.current.structures) {
      await manager.component.updateRepresentationsTheme(structure.components, {
        color: provider.name,
      });
    }
  });
}

function comparison(target, otd, af3) {
  const values = [Number(otd), Number(af3)].filter(Number.isFinite);
  const scale = Math.max(1, ...values.map(Math.abs));
  const row = (label, value, className = '') => `
    <div class="bar-row ${className}">
      <label>${label}</label>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Number(value)) / scale * 100}%"></div></div>
      <b>${fmt(value)}</b>
    </div>`;
  const delta = Number(otd) - Number(af3);
  $(target).innerHTML = `${row('OTD', otd)}${row('AF3', af3, 'af3')}`;
}

function bestPair(left, right, mode = 'higher', target = 0) {
  const a = Number(left); const b = Number(right);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return ['', ''];
  const leftWins = mode === 'higher' ? a > b : Math.abs(a - target) < Math.abs(b - target);
  return leftWins ? ['best', ''] : ['', 'best'];
}

function metricTable(target, prefix) {
  const m = state.protein.metrics;
  const af3Target = Number(m[`af3_${prefix}_target_mean`]);
  const otdTarget = Number(m[`otd_${prefix}_target_mean`]);
  const targetMean = Number.isFinite(otdTarget) ? otdTarget : af3Target;
  const definitions = [
    ['Spearman <span class="rho">ρ</span>', m[`af3_${prefix}`], m[`otd_${prefix}`], 'higher'],
    ['Pearson r', m[`af3_${prefix}_pearson`], m[`otd_${prefix}_pearson`], 'higher'],
    ['Mean predicted error', m[`af3_${prefix}_prediction_mean`], m[`otd_${prefix}_prediction_mean`], 'closest'],
  ];
  const rows = definitions.map(([label, af3, otd, mode]) => {
    const [af3Class, otdClass] = bestPair(af3, otd, mode, targetMean);
    return `<tr><th>${label}</th><td class="${af3Class}">${fmt(af3)}</td><td class="${otdClass}">${fmt(otd)}</td></tr>`;
  }).join('');
  $(target).innerHTML = `<table class="metric-table"><thead><tr><th>Index</th><th>AF3</th><th>OTD</th></tr></thead><tbody>${rows}<tr class="target-row"><th>Observed mean error</th><td>${fmt(af3Target)}</td><td>${fmt(otdTarget)}</td></tr></tbody></table>`;
}

function drawProfile() {
  const canvas = $('#profile-chart');
  const ratio = Math.min(devicePixelRatio, 2);
  const width = canvas.clientWidth || 720;
  const height = 180;

  canvas.width = width * ratio;
  canvas.height = height * ratio;

  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const profiles = state.protein.profiles;
  const plddt = profiles.otd_plddt;

  const predictedError =
    profiles.otd_lddt_error?.map((value) => 100 * Number(value))
    || plddt?.map((value) => 100 - Number(value));

  const observedError =
    profiles.observed_lddt_error?.map((value) => 100 * Number(value));

  const dispersion = profiles.residue_dispersion;

  context.clearRect(0, 0, width, height);

  if (!predictedError || !observedError || !dispersion) {
    context.fillStyle = '#74746e';
    context.font = '14px "CMU Sans Serif"';
    context.textAlign = 'center';
    context.fillText(
      'Profile not available in this legacy export',
      width / 2,
      height / 2
    );
    return;
  }

  const spreadMax = Math.max(
    0.1,
    ...dispersion.filter(Number.isFinite)
  );

  const margin = {
    top: 25,
    right: 42,
    bottom: 26,
    left: 42
  };

  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;

  const colors = {
    predicted: '#111111',
    observed: '#c5543d',
    dispersion: '#9b9b94',
    muted: '#777770',
    grid: '#deded7'
  };

  // Draw mathematical epsilon with a proper subscript.
  const drawEpsilon = (subscript, x, y, color = colors.muted) => {
    context.save();
    context.fillStyle = color;
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';

    context.font = 'italic 12px "CMU Serif"';
    context.fillText('ε', x, y);
    const epsilonWidth = context.measureText('ε').width;

    context.font = '8px "CMU Sans Serif"';
    context.fillText(subscript, x + epsilonWidth, y + 3);
    const subscriptWidth = context.measureText(subscript).width;

    context.restore();

    return epsilonWidth + subscriptWidth;
  };

  // Draw an epsilon label with its measurement unit.
  const drawEpsilonLabel = (subscript, suffix, x, y, align = 'left') => {
    context.save();

    context.font = '10px "CMU Sans Serif"';
    const suffixWidth = context.measureText(suffix).width;

    context.font = 'italic 12px "CMU Serif"';
    const epsilonWidth = context.measureText('ε').width;

    context.font = '8px "CMU Sans Serif"';
    const subscriptWidth = context.measureText(subscript).width;

    const totalWidth = epsilonWidth + subscriptWidth + suffixWidth;
    const startX = align === 'right' ? x - totalWidth : x;

    const symbolWidth = drawEpsilon(subscript, startX, y);

    context.fillStyle = colors.muted;
    context.font = '10px "CMU Sans Serif"';
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(suffix, startX + symbolWidth, y);

    context.restore();
  };

  // Draw grid lines and Y-axis tick labels.
  context.font = '10px "CMU Sans Serif"';
  context.fillStyle = colors.muted;
  context.strokeStyle = colors.grid;
  context.lineWidth = 0.7;

  [0, 25, 50, 75, 100].forEach((tick) => {
    const y = margin.top + (1 - tick / 100) * plotHeight;

    context.beginPath();
    context.moveTo(margin.left, y);
    context.lineTo(width - margin.right, y);
    context.stroke();

    context.textAlign = 'right';
    context.fillText(String(tick), margin.left - 8, y + 3);

    context.textAlign = 'left';
    context.fillText(
      fmt(spreadMax * tick / 100, 1),
      width - margin.right + 8,
      y + 3
    );
  });

  // Draw a profile curve.
  const line = (values, max, color, lineWidth, dash = []) => {
    context.save();
    context.beginPath();

    let started = false;

    values.forEach((value, index) => {
      const numericValue = Number(value);

      if (!Number.isFinite(numericValue)) {
        started = false;
        return;
      }

      const x =
        margin.left +
        (index / Math.max(values.length - 1, 1)) * plotWidth;

      const y =
        margin.top +
        (1 - Math.min(Math.max(numericValue / max, 0), 1)) * plotHeight;

      if (started) {
        context.lineTo(x, y);
      } else {
        context.moveTo(x, y);
        started = true;
      }
    });

    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.setLineDash(dash);
    context.stroke();
    context.restore();
  };

  line(dispersion, spreadMax, colors.dispersion, 1, [4, 3]);
  line(observedError, 100, colors.observed, 1.45);
  line(predictedError, 100, colors.predicted, 1.8);

  // Y-axis labels positioned close to the top edge.
  const axisLabelY = 12;

  drawEpsilonLabel('F', ' (%)', 2, axisLabelY, 'left');
  drawEpsilonLabel('D', ' (Å)', width - 2, axisLabelY, 'right');

  // Draw the residue index range.
  context.fillStyle = colors.muted;
  context.font = '10px "CMU Sans Serif"';
  context.textAlign = 'center';
  context.fillText(
    `1–${predictedError.length}`,
    width / 2,
    height - 5
  );
}

function drawMatrix(selector, matrix, labelSelector) {
  const canvas = $(selector); const context = canvas.getContext('2d');
  if (!matrix?.length) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#f0f0eb'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#74746e'; context.font = '18px "CMU Sans Serif"'; context.textAlign = 'center';
    context.fillText('Not available in this legacy export', canvas.width / 2, canvas.height / 2);
    $(labelSelector).textContent = '—';
    return;
  }
  const size = matrix.length; const max = 30;
  const image = context.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const row = Math.min(size - 1, Math.floor(y / canvas.height * size));
      const column = Math.min(size - 1, Math.floor(x / canvas.width * size));
      const t = Math.min(Number(matrix[row][column]) / max, 1);
      const low = [0, 86, 59]; const high = [246, 248, 232];
      const pixel = (y * canvas.width + x) * 4;
      image.data[pixel] = Math.round(low[0] + t * (high[0] - low[0]));
      image.data[pixel + 1] = Math.round(low[1] + t * (high[1] - low[1]));
      image.data[pixel + 2] = Math.round(low[2] + t * (high[2] - low[2]));
      image.data[pixel + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const observedMax = Math.max(...matrix.flat().map(Number).filter(Number.isFinite), 0);
  $(labelSelector).textContent = `max ${fmt(observedMax, 1)} Å`;
}

function drawConsistencyProfile() {
  const canvas = $('#consistency-profile-chart');
  const ratio = Math.min(devicePixelRatio, 2);
  const width = canvas.clientWidth || 720; const height = 260;
  canvas.width = width * ratio; canvas.height = height * ratio;
  const context = canvas.getContext('2d'); context.scale(ratio, ratio);
  const dispersion = state.protein.profiles.residue_dispersion;
  const fit = state.protein.profiles.residue_fit_error;
  context.clearRect(0, 0, width, height);
  if (!dispersion?.length || !fit?.length) {
    context.fillStyle = '#74746e'; context.font = '13px "CMU Sans Serif"'; context.textAlign = 'center';
    context.fillText('Available after re-evaluating this checkpoint', width / 2, height / 2);
    return;
  }
  const margin = { top: 14, right: 18, bottom: 25, left: 43 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const max = Math.max(...dispersion, ...fit, 0.1);
  context.font = '10px "CMU Sans Serif"'; context.fillStyle = '#777770';
  [0, .25, .5, .75, 1].forEach((fraction) => {
    const y = margin.top + (1 - fraction) * plotHeight;
    context.strokeStyle = '#deded7'; context.beginPath(); context.moveTo(margin.left, y); context.lineTo(width - margin.right, y); context.stroke();
    context.textAlign = 'right'; context.fillText(fmt(max * fraction, 1), margin.left - 7, y + 3);
  });
  const line = (values, color, lineWidth) => {
    context.beginPath();
    values.forEach((value, index) => {
      const x = margin.left + index / Math.max(values.length - 1, 1) * plotWidth;
      const y = margin.top + (1 - Number(value) / max) * plotHeight;
      index ? context.lineTo(x, y) : context.moveTo(x, y);
    });
    context.strokeStyle = color; context.lineWidth = lineWidth; context.stroke();
  };
  line(fit, '#111', 1.7); line(dispersion, '#9b9b94', 1.35);
  context.fillStyle = '#777770'; context.textAlign = 'left'; context.fillText('soft-lDDT error', 3, 10);
  context.textAlign = 'center'; context.fillText(`1                                    ${fit.length}`, width / 2, height - 4);
}

function drawConsistencyMatrix(selector, matrix, labelSelector, sharedMax) {
  const canvas = $(selector); const context = canvas.getContext('2d');
  if (!matrix?.length) {
    context.fillStyle = '#f0f0eb'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#74746e'; context.font = '16px "CMU Sans Serif"'; context.textAlign = 'center';
    context.fillText('Available after re-evaluation', canvas.width / 2, canvas.height / 2);
    $(labelSelector).textContent = '—'; return;
  }
  const size = matrix.length; const image = context.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
    const row = Math.min(size - 1, Math.floor(y / canvas.height * size));
    const column = Math.min(size - 1, Math.floor(x / canvas.width * size));
    const t = Math.min(Number(matrix[row][column]) / sharedMax, 1);
    const shade = Math.round(250 - 225 * t); const pixel = (y * canvas.width + x) * 4;
    image.data[pixel] = shade; image.data[pixel + 1] = shade; image.data[pixel + 2] = shade; image.data[pixel + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  $(labelSelector).textContent = `max ${fmt(Math.max(...matrix.flat()), 1)} Å`;
}

function consistencyCards() {
  const m = state.protein.metrics;
  const cards = [
    ['OTD pLDDT', 'Residue-level consistency', m.epsilon_df_residue, m.epsilon_df_residue_pearson, m.epsilon_df_residue_prediction_mean, m.epsilon_df_residue_target_mean],
    ['OTD PAE', 'Pair-level consistency', m.epsilon_df_pair, m.epsilon_df_pair_pearson, m.epsilon_df_pair_prediction_mean, m.epsilon_df_pair_target_mean],
  ];
  $('#consistency-cards').innerHTML = cards.map(([name, subtitle, rho, pearson, prediction, target]) => `
    <article class="card consistency-card">
      <div><p class="kicker">${name}</p><h3>${subtitle}</h3></div>
      <div class="consistency-values"><div><span>Spearman <i class="rho">ρ</i></span><b>${fmt(rho)}</b></div><div><span>Pearson r</span><b>${fmt(pearson)}</b></div><div><span>Mean dispersion</span><b>${fmt(prediction)}</b></div><div><span>Mean realised error</span><b>${fmt(target)}</b></div></div>
    </article>`).join('');
}

function summaryMetric(name) { return state.index.summary.find((row) => row.metric === name) || {}; }

function globalTable() {
  const sections = [
    ['pLDDT error', summaryMetric('af3_lddt'), summaryMetric('otd_lddt')],
    ['PAE', summaryMetric('af3_pae'), summaryMetric('otd_pae')],
  ];
  const cells = (af3, otd, key) => {
    const [a, o] = bestPair(af3[key], otd[key]);
    return `<td class="${a}">${fmt(af3[key])}</td><td class="${o}">${fmt(otd[key])}</td>`;
  };
  const consistency = [
    ['Residue consistency', summaryMetric('epsilon_df_residue')],
    ['Pair consistency', summaryMetric('epsilon_df_pair')],
  ];
  const consistencyRows = consistency.map(([label, metric]) => `<tr class="consistency-row"><th>${label}</th><td colspan="2">${fmt(metric.pooled_rho)}</td><td colspan="2">${fmt(metric.macro_rho)}</td><td colspan="2">${fmt(metric.between_protein_rho)}</td></tr>`).join('');
  $('#global-table').innerHTML = `<thead><tr><th rowspan="2">Metric</th><th colspan="2">Pooled</th><th colspan="2">Macro</th><th colspan="2">Between proteins</th></tr><tr><th>AF3</th><th>OTD</th><th>AF3</th><th>OTD</th><th>AF3</th><th>OTD</th></tr></thead><tbody>${sections.map(([label, af3, otd]) => `<tr><th>${label}</th>${cells(af3, otd, 'pooled_rho')}${cells(af3, otd, 'macro_rho')}${cells(af3, otd, 'between_protein_rho')}</tr>`).join('')}${consistencyRows}</tbody>`;
}

function lossTable() {
  const losses = state.index.training_losses;
  if (!losses?.rows?.length || !losses.history?.length) {
    $('#loss-chart').innerHTML = '<p class="empty-note">Training losses are unavailable for this export.</p>';
    $('#loss-components').innerHTML = '';
    return;
  }
  const chart = (history, compact = false) => {
    const width = 760; const height = compact ? 118 : 230;
    const margin = compact ? { left: 8, right: 8, top: 12, bottom: 18 } : { left: 48, right: 16, top: 18, bottom: 28 };
    const values = history.flatMap((row) => [Number(row.train), Number(row.validation)]).filter(Number.isFinite);
    let low = Math.min(...values); let high = Math.max(...values);
    const padding = Math.max((high - low) * .08, 1e-6); low -= padding; high += padding;
    const x = (epoch) => margin.left + (epoch - 1) / Math.max(losses.last_epoch - 1, 1) * (width - margin.left - margin.right);
    const y = (value) => margin.top + (high - value) / (high - low) * (height - margin.top - margin.bottom);
    const points = (key) => history.map((row) => `${x(row.epoch).toFixed(1)},${y(Number(row[key])).toFixed(1)}`).join(' ');
    const grid = compact ? '' : [0, .25, .5, .75, 1].map((fraction) => {
      const value = low + (high - low) * fraction; const yy = y(value);
      return `<line x1="${margin.left}" y1="${yy}" x2="${width - margin.right}" y2="${yy}" class="loss-grid"/><text x="${margin.left - 7}" y="${yy + 3}" class="loss-axis">${fmt(value, 3)}</text>`;
    }).join('');
    return `<svg class="loss-svg" viewBox="0 0 ${width} ${height}" role="img">${grid}<line x1="${x(losses.best_epoch)}" y1="${margin.top}" x2="${x(losses.best_epoch)}" y2="${height - margin.bottom}" class="checkpoint-best"/><line x1="${x(losses.last_epoch)}" y1="${margin.top}" x2="${x(losses.last_epoch)}" y2="${height - margin.bottom}" class="checkpoint-last"/><polyline points="${points('train')}" class="loss-train"/><polyline points="${points('validation')}" class="loss-validation"/>${compact ? '' : `<text x="${margin.left}" y="${height - 5}" class="loss-axis">1</text><text x="${width - margin.right}" y="${height - 5}" text-anchor="end" class="loss-axis">${losses.last_epoch}</text>`}</svg>`;
  };
  $('#loss-chart').innerHTML = `${chart(losses.history)}<div class="loss-legend"><span class="train">Training</span><span class="validation">Validation</span><span class="best-checkpoint">Best · epoch ${losses.best_epoch}</span><span class="last-checkpoint">Last · epoch ${losses.last_epoch}</span></div>`;
  $('#loss-components').innerHTML = losses.rows.map((row) => `
    <article class="card loss-component"><div class="loss-component-head"><h3>${row.label}</h3><span>λ ${fmt(row.coefficient, 3)}</span></div>${chart(row.history, true)}<div class="loss-component-values"><span>Best validation <b>${fmt(row.best_weighted, 5)}</b></span><span>Last validation <b>${fmt(row.last_weighted, 5)}</b></span></div></article>
  `).join('');
}

function scoreCells(af3, otd) {
  const [af3Class, otdClass] = bestPair(af3, otd);
  return `<td class="${af3Class}">${fmt(af3)}</td><td class="${otdClass}">${fmt(otd)}</td>`;
}

function proteinTable() {
  const rows = state.index.proteins.map((protein) => `<tr><th><a href="#top" data-protein="${protein.id}">${protein.id.toUpperCase()}</a></th><td>${protein.length}</td>${scoreCells(protein.metrics.af3_lddt, protein.metrics.otd_lddt)}${scoreCells(protein.metrics.af3_pae, protein.metrics.otd_pae)}<td>${fmt(protein.metrics.epsilon_df_residue)}</td><td>${fmt(protein.metrics.epsilon_df_pair)}</td></tr>`).join('');
  $('#protein-table').innerHTML = `<thead><tr><th rowspan="2">Protein</th><th rowspan="2">Residues</th><th colspan="2">pLDDT <i class="rho">ρ</i></th><th colspan="2">PAE <i class="rho">ρ</i></th><th colspan="2">Internal consistency</th></tr><tr><th>AF3</th><th>OTD</th><th>AF3</th><th>OTD</th><th>Residue</th><th>Pair</th></tr></thead><tbody>${rows}</tbody>`;
}

async function selectProtein(id) {
  state.protein = await json(`${state.modelBase}/proteins/${id}.json?t=${Date.now()}`);
  const m = state.protein.metrics;
  $('#protein-select').value = id;
  $('#protein-title').textContent = id.toUpperCase();
  $('#residue-count').textContent = state.protein.length;
  $('#sample-count').textContent = state.protein.samples ?? m.samples ?? '—';
  $('#headline-plddt').textContent = fmt(m.otd_lddt);
  $('#headline-pae').textContent = fmt(m.otd_pae);
  comparison('#lddt-bars', m.otd_lddt, m.af3_lddt);
  comparison('#pae-bars', m.otd_pae, m.af3_pae);
  metricTable('#lddt-table', 'lddt'); metricTable('#pae-table', 'pae');
  consistencyCards(); drawProfile(); drawConsistencyProfile();
  drawMatrix('#af3-pae-matrix', state.protein.matrices.af3_pae ?? state.protein.matrices.pae, '#af3-matrix-max');
  drawMatrix('#otd-pae-matrix', state.protein.matrices.otd_pae, '#otd-matrix-max');
  const pairFit = state.protein.matrices.pair_fit_error;
  const pairDispersion = state.protein.matrices.pair_dispersion;
  const pairMax = Math.max(
    ...(pairFit?.flat().map(Number).filter(Number.isFinite) || []),
    ...(pairDispersion?.flat().map(Number).filter(Number.isFinite) || []), 0.1,
  );
  drawConsistencyMatrix('#pair-fit-matrix', pairFit, '#pair-fit-max', pairMax);
  drawConsistencyMatrix('#pair-dispersion-matrix', pairDispersion, '#pair-dispersion-max', pairMax);
  $('#active-checkpoint-profile').textContent = state.checkpointId;
  $('#active-checkpoint-pae').textContent = state.checkpointId;
  await Promise.all(Object.values(state.viewers).map((viewer) => viewer.plugin.clear()));
  const cacheKey = Date.now();
  await Promise.all([
    state.viewers.mean.loadStructureFromUrl(`${state.protein.files.mean}?t=${cacheKey}`, 'pdb', false),
    state.viewers.confidence.loadStructureFromUrl(`${state.protein.files.otd_plddt || state.protein.files.mean}?t=${cacheKey}`, 'pdb', false),
    state.viewers.error.loadStructureFromUrl(`${state.protein.files.observed_error || state.protein.files.mean}?t=${cacheKey}`, 'pdb', false),
  ]);
  await Promise.all([
    applyResidueTheme(state.viewers.confidence, residueThemeProvider(
      'otd-residue-plddt', 'OTD pLDDT by residue',
      state.protein.profiles.otd_plddt, af3ConfidenceColor,
    )),
    applyResidueTheme(state.viewers.error, residueThemeProvider(
      'otd-residue-error', 'Observed error by residue',
      state.protein.profiles.observed_lddt_error, whiteRedErrorColor,
    )),
  ]);
  state.viewers.error.plugin.canvas3d?.camera.setState(
    state.viewers.confidence.plugin.canvas3d?.camera.state, 0,
  );
}

async function selectCheckpoint(id) {
  const selectedModel = state.models.models.find((model) => model.id === state.modelId);
  const checkpoints = selectedModel.checkpoints || [{ id: 'best', label: 'Best', base: selectedModel.base }];
  const selected = checkpoints.find((checkpoint) => checkpoint.id === id) || checkpoints[0];
  state.checkpointId = selected.id;
  state.modelBase = selected.base || selectedModel.base || `/data/models/${state.modelId}`;
  state.index = await json(`${state.modelBase}/index.json?t=${Date.now()}`);
  $('#protein-select').innerHTML = state.index.proteins.map((protein) => `<option value="${protein.id}">${protein.id.toUpperCase()} · ${protein.length} residues</option>`).join('');
  lossTable(); globalTable(); proteinTable();
  await selectProtein(state.index.proteins[0].id);
}

async function selectModel(id) {
  state.modelId = id;
  const selected = state.models.models.find((model) => model.id === id);
  const checkpoints = selected.checkpoints || [{ id: 'best', label: 'Best', base: selected.base }];
  $('#checkpoint-select').innerHTML = checkpoints.map((checkpoint) => `<option value="${checkpoint.id}">${checkpoint.label}</option>`).join('');
  const checkpointId = checkpoints.some((checkpoint) => checkpoint.id === state.checkpointId)
    ? state.checkpointId : checkpoints[0].id;
  $('#checkpoint-select').value = checkpointId;
  await selectCheckpoint(checkpointId);
}

async function loadModels(preferredId = state.modelId) {
  state.models = await json(`/data/models/index.json?t=${Date.now()}`);
  $('#model-select').innerHTML = state.models.models.map((model) => `<option value="${model.id}">${model.label}</option>`).join('');
  const selectedId = state.models.models.some((model) => model.id === preferredId)
    ? preferredId
    : state.models.models[0]?.id;
  if (!selectedId) throw new Error('No ingested models are available');
  $('#model-select').value = selectedId;
  await selectModel(selectedId);
}

async function refreshModels() {
  const button = $('#refresh-models');
  const status = $('#refresh-status');
  if (refreshStatusTimer) clearTimeout(refreshStatusTimer);
  button.disabled = true;
  status.textContent = 'Scanning completed runs…';
  try {
    const response = await fetch('/api/refresh-runs', { method: 'POST' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Refresh failed');
    await loadModels();
    status.textContent = result.message || 'Models refreshed';
  } catch (error) {
    status.textContent = error.message;
    console.error(error);
  } finally {
    button.disabled = false;
    refreshStatusTimer = setTimeout(() => { status.textContent = ''; }, 3000);
  }
}

async function init() {
  try {
    const response = await fetch('/api/refresh-runs');
    if (response.ok) $('#refresh-picker').hidden = false;
  } catch (_) {
    // Static builds deliberately have no local ingestion endpoint.
  }
  await setupViewers();
  await loadModels();
}

$('#model-select').addEventListener('change', (event) => selectModel(event.target.value));
$('#checkpoint-select').addEventListener('change', (event) => selectCheckpoint(event.target.value));
$('#protein-select').addEventListener('change', (event) => selectProtein(event.target.value));
$('#reset-view').addEventListener('click', () => state.viewers.mean?.plugin.managers.camera.reset(undefined, 250));
$('#reset-confidence-view').addEventListener('click', () => state.viewers.confidence?.plugin.managers.camera.reset(undefined, 250));
$('#reset-error-view').addEventListener('click', () => state.viewers.error?.plugin.managers.camera.reset(undefined, 250));
$('#refresh-models').addEventListener('click', refreshModels);
$('#protein-table').addEventListener('click', (event) => { const link = event.target.closest('[data-protein]'); if (link) selectProtein(link.dataset.protein); });
window.addEventListener('resize', () => { if (state.protein) { drawProfile(); drawConsistencyProfile(); } });
init().catch((error) => { $('#protein-title').textContent = 'Viewer unavailable'; console.error(error); });
