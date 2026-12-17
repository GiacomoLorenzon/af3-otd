import { initHome } from './home.js';
import { scatter, distribution, profile, matrix, resizeCharts, resetChart } from './charts.js';
import { renderModel } from './model.js';
import { OrderedSet } from 'molstar/lib/mol-data/int.js';
import { Viewer } from 'molstar/lib/apps/viewer/app';
import { Bond, StructureElement, Unit } from 'molstar/lib/mol-model/structure.js';
import { ColorThemeCategory } from 'molstar/lib/mol-theme/color/categories.js';
import 'molstar/build/viewer/molstar.css';
import './style.css';
import './font.css';

const $ = (selector) => document.querySelector(selector);
if (import.meta.env.MODE === "demo") $("#demo-notice").hidden = false;
const state = { models: null, modelId: null, checkpointId: null, index: null, protein: null, viewers: {}, view: 'dataset', datasetProteinId: null, datasetLimit: 80 };
let refreshStatusTimer = null;
const finite = (value) => value !== null && value !== '' && Number.isFinite(Number(value));
const fmt = (value, digits = 3) => finite(value) ? Number(value).toFixed(digits) : '—';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const OTD_BLUE = '#1769e0';
const OTD_BLUE_HEX = 0x1769e0;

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

function uniformThemeProvider(name, label, color) {
  const factory = (_ctx, props) => ({
    factory, granularity: 'uniform', color: () => color, props,
    description: label,
  });
  return {
    name, label, category: ColorThemeCategory.Misc, factory,
    getParams: () => ({}), defaultValues: {}, isApplicable: () => true,
  };
}

function assetUrl(path) {
  if (!path?.startsWith('/')) return path;
  return `${import.meta.env.BASE_URL}${path.slice(1)}`;
}

async function json(path) {
  const response = await fetch(assetUrl(path));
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
  const [mean, confidence, error, dataset] = await Promise.all([
    createViewer('viewer'), createViewer('confidence-viewer'), createViewer('error-viewer'), createViewer('dataset-viewer'),
  ]);
  state.viewers = { mean, confidence, error, dataset };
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
  const values = [otd, af3].filter(finite).map(Number);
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
  if (!finite(left) || !finite(right)) return ['', ''];
  const a = Number(left); const b = Number(right);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return ['', ''];
  const leftWins = mode === 'higher'
    ? a > b
    : mode === 'lower'
      ? a < b
      : Math.abs(a - target) < Math.abs(b - target);
  return leftWins ? ['best', ''] : ['', 'best'];
}

function metricTable(target, prefix) {
  const m = state.protein.metrics;
  const af3Target = Number(m[`af3_${prefix}_target_mean`]);
  const otdTarget = Number(m[`otd_${prefix}_target_mean`]);
  const targetMean = Number.isFinite(otdTarget) ? otdTarget : af3Target;
  const definitions = [
    ['Spearman <span class="rho">ρ</span>', m[`af3_${prefix}`], m[`otd_${prefix}`], 'higher'],
    ['Mean predicted error', m[`af3_${prefix}_prediction_mean`], m[`otd_${prefix}_prediction_mean`], 'lower'],
    ['Observed mean error', af3Target, otdTarget],
  ];
  $(target).innerHTML = definitions.map(([label, af3, otd, mode]) => {
    const [a, b] = mode ? bestPair(af3, otd, mode, targetMean) : ['', ''];
    const values = !mode && af3 === otd ? fmt(af3)
      : `AF3 <span class="${a}">${fmt(af3)}</span> · OTD <span class="${b}">${fmt(otd)}</span>`;
    return `<div><div>${label}</div><div>${values}</div></div>`;
  }).join('');
}

function drawProfile() {
  const profiles = state.protein.profiles;
  const predicted = profiles.otd_lddt_error?.map((value) => finite(value) ? 100 * Number(value) : null)
    || profiles.otd_plddt?.map((value) => finite(value) ? 100 - Number(value) : null);
  profile('#profile-chart', [
    { name: 'Observed error', values: profiles.observed_lddt_error?.map((value) => finite(value) ? 100 * Number(value) : null), color: '#222' },
    { name: '100 − OTD pLDDT', values: predicted, color: OTD_BLUE },
  ], { y: 'Residue error (%)', protein: state.protein.id, revision: proteinRevision(),
    onPoint: openChartPoints, layout: { yaxis: { title: { text: 'Residue error (%)' }, range: [0, 100], automargin: true, tickfont: {size: 11} } } });
}

function drawMatrix(selector, values, labelSelector) {
  matrix(selector, values, { length: state.protein.length, max: 30, onRegion: focusPaeRegion,
    colorscale: [[0, '#00563b'], [1, '#f6f8e8']], revision: proteinRevision(),
    protein: state.protein.id, onPoint: openChartPoints });
  $(labelSelector).textContent = values?.length ? `max ${fmt(Math.max(...values.flat().filter(finite).map(Number)), 1)} Å` : '—';
}

function drawConsistencyProfile() {
  if (!state.protein.profiles.residue_dispersion) return;
  profile('#consistency-profile-chart', [
    { name: 'Realised error εF', values: state.protein.profiles.residue_fit_error, color: '#222' },
    { name: 'Dispersion εD', values: state.protein.profiles.residue_dispersion, color: '#b73779', dash: 'dash' },
  ], { y: 'Absolute difference', protein: state.protein.id, revision: proteinRevision(), onPoint: openChartPoints });
}

function drawConsistencyMatrix(selector, values, labelSelector, sharedMax) {
  matrix(selector, values, { length: state.protein.length, max: sharedMax,
    colorscale: selector.includes('fit') ? [[0, '#fafafa'], [1, '#191919']]
      : [[0, '#000004'], [.25, '#51127c'], [.5, '#b73779'], [.75, '#fb8861'], [1, '#fcfdbf']],
    protein: state.protein.id, revision: proteinRevision(), onPoint: openChartPoints });
  $(labelSelector).textContent = values?.length ? `max ${fmt(sharedMax, 2)}` : '—';
}

function drawCorrelations(data) {
  const cards = $('#consistency-cards');
  for (const key of ['residue', 'pair']) {
    const pair = key === 'pair';
    const { indices, x, y, count, rho } = data[key];
    const unit = pair ? ' (Å)' : '';
    const target = key + '-correlation';
    let card = $('#' + target)?.parentElement;
    if (!card) {
      card = document.createElement('article');
      card.className = 'card consistency-card';
      card.innerHTML = `
        <div class="section-head"><h3>${pair ? 'Residue pairs · pAE' : 'Residues · LDDT'}</h3>
          <button class="plot-reset" data-reset-chart="${target}" type="button">Reset zoom</button></div>
        <p></p><div class="chart-plot" id="${target}"></div><p class="plot-hint"></p>`;
      cards.append(card);
    }
    card.querySelector('p').innerHTML = `Spearman ρ <b>${fmt(rho)}</b>`;
    const subset = indices.length < count ? indices.length.toLocaleString('en') + ' points shown · ' : '';
    card.querySelector('.plot-hint').textContent =
      `${subset}Correlations across ${count.toLocaleString('en')} valid ${pair ? 'pairs' : 'residues'}`;
    const { id, length } = state.protein;
    const rows = indices.map((index, i) => ({
      id, x: x[i], y: y[i], residue: index % length + 1,
      alignment: pair ? Math.floor(index / length) + 1 : undefined,
    }));
    const high = Math.max(.01, ...x, ...y) * 1.05;
    const commonAxis = { range: [0, high], constrain: 'domain' };
    scatter('#' + target, [{ rows, color: '#4169e1', name: pair ? 'Pairs' : 'Residues' }], {
      x: 'Dispersion ε<sub>D</sub>' + unit, y: 'Error ε<sub>F</sub>' + unit,
      pointLabel: row => pair ? `Alignment ${row.alignment} · Measured ${row.residue}` : `Residue ${row.residue}`,
      boundedZoom: true, markerSize: pair ? 4 : 6, revision: proteinRevision(),
      onPoint: openChartPoints,
      layout: {
        showlegend: false,
        height: undefined, margin: { l: 56, r: 12, t: 12, b: 56 },
        xaxis: commonAxis,
        yaxis: { ...commonAxis, scaleanchor: 'x', scaleratio: 1 },
        shapes: [{ type: 'line', layer: 'below', x0: 0, y0: 0, x1: high, y1: high,
          line: { color: '#666', width: 1.3, dash: 'dash' } }],
      },
    });
  }
}

async function showConsistency() {
  const protein = state.protein;
  if (state.view !== 'protein' || protein.inspectionStarted) return;
  protein.inspectionStarted = true;
  const cards = $('#consistency-cards');
  const plots = $('.consistency-visual-grid');
  const status = $('#consistency-status');
  cards.hidden = plots.hidden = true;
  status.textContent = '';
  if (!protein.profiles.residue_dispersion) {
    if (!protein.has_mean) {
      status.textContent = 'This export has no ensemble samples. Mean confidence alone cannot determine dispersion.';
      return;
    }
    status.textContent = 'Computing correlations from saved samples… The first calculation may take a minute.';
    try {
      const dataset = state.modelBase.split('/').pop();
      const data = protein.consistency ?? await json(`/api/consistency/${dataset}/${protein.id}`);
      if (protein !== state.protein) return;
      if (!data) {
        status.textContent = 'No ensemble samples are available for this protein.';
        return;
      }
      Object.assign(protein.profiles, data.profiles);
      Object.assign(protein.matrices, data.matrices);
      status.textContent = '';
      cards.hidden = false;
      drawCorrelations(data);
    } catch (error) {
      if (protein !== state.protein) return;
      console.warn(error);
      status.textContent = 'Could not load correlations. Open the local viewer with access to the saved ensemble samples.';
      protein.inspectionStarted = false;
      return;
    }
  }
  plots.hidden = false;
  drawConsistencyProfile();
  const { pair_fit_error: fit, pair_dispersion: dispersion } = protein.matrices;
  const max = [fit, dispersion].flat(2).reduce((high, value) => Math.max(high, value || 0), .1);
  drawConsistencyMatrix('#pair-fit-matrix', fit, '#pair-fit-max', max);
  drawConsistencyMatrix('#pair-dispersion-matrix', dispersion, '#pair-dispersion-max', max);
}

function summaryMetric(name) { return state.index.summary.find((row) => row.metric === name) || {}; }

function globalTable() {
  const sections = [
    ['pLDDT error', summaryMetric('af3_lddt'), summaryMetric('otd_lddt')],
    ['pAE', summaryMetric('af3_pae'), summaryMetric('otd_pae')],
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

function scoreCells(af3, otd) {
  const [af3Class, otdClass] = bestPair(af3, otd);
  return `<td class="${af3Class}">${fmt(af3)}</td><td class="${otdClass}">${fmt(otd)}</td>`;
}

const SPLITS = {
  train: { name: 'Training', color: '#666666', fill: 'rgba(102,102,102,0.14)' },
  validation: { name: 'Validation', color: '#dc143c', fill: 'rgba(220,20,60,0.13)' },
  test: { name: 'Test', color: '#4169e1', fill: 'rgba(65,105,225,0.13)' },
};
function proteinRevision() { return `${state.modelId}/${state.checkpointId}/${state.protein?.id}`; }

const hiddenSplits = new Set();

function datasetCharts(scatterOnly = false) {
  const revision = state.modelId + '/' + state.checkpointId + '/' + [...hiddenSplits].join(',');
  const metric = $('#scatter-metric');
  const rows = datasetRows().filter(row => !row.excluded_from_training);
  metric.options[0].disabled = !rows.some(row => finite(row.af3_mean_plddt));
  if (metric.options[0].disabled) metric.value = 'resolution';
  const confidence = metric.value === 'confidence';
  const groups = Object.entries(SPLITS).filter(([split]) => !hiddenSplits.has(split)).map(([split, style]) => ({ ...style,
    rows: rows.filter(row => row.split === split).map(row => ({
      id: row.protein_id, split, x: Number(row.length),
      resolution: finite(row.resolution_angstrom) ? Number(row.resolution_angstrom) : NaN,
      confidence: finite(row.af3_mean_plddt) ? Number(row.af3_mean_plddt) : NaN,
    })),
  }));
  const common = { revision, onPoint: openChartPoints, boundedZoom: true,
    layout: { showlegend: false, margin: { l: 45, r: 12, t: 10, b: 42 } } };
  const scatterGroups = groups.map(group => ({ ...group,
    rows: group.rows.map(row => ({ ...row, y: row[metric.value] })),
  }));
  scatter('#dataset-scatter', scatterGroups, { ...common, revision: revision + '/' + metric.value,
    x: 'Length (residues)', y: confidence ? 'Mean AF3 Cα pLDDT' : 'Resolution (Å)', markerSize: 4 });
  if (scatterOnly) return;
  const series = key => groups.map(group => ({ ...group, rows: group.rows.map(row => ({ ...row, value: row[key] })) }));
  distribution('#dataset-histogram', series('x'), { ...common, layout: { ...common.layout, barmode: 'stack' }, x: 'Length (residues)', y: 'Proteins' });
  const violin = { ...common, kind: 'violin', markerSize: 2.5,
    layout: { ...common.layout, xaxis: { fixedrange: true } } };
  distribution('#dataset-length-violin', series('x'), { ...violin, y: 'Length (residues)' });
  distribution('#dataset-resolution-violin', series('resolution'), { ...violin, y: 'Resolution (Å)' });
}

function statisticalPanels() {
  const revision = `${state.modelId}/${state.checkpointId}`;
  hiddenSplits.clear();
  datasetCharts();
  const proteins = state.index.evaluation_metrics || state.index.validation_metrics || state.index.proteins || [];
  const rows = proteins.map((row) => ({ id: row.id, x: Number(row.length), y: finite(row.metrics?.otd_lddt) ? Number(row.metrics.otd_lddt) : NaN }));
  scatter('#results-scatter', [{ name: 'OTD', color: OTD_BLUE, rows }], { x: 'Sequence length (residues)', y: 'LDDT Spearman ρ', revision, onPoint: openChartPoints });
  distribution('#results-histogram', [{ name: 'OTD', color: OTD_BLUE, rows: rows.map((row) => ({ ...row, value: row.y })) }], { x: 'LDDT Spearman ρ', y: 'Proteins', revision, onPoint: openChartPoints });
  const ranking = [['AF3', '#77776e', 'af3_lddt'], ['OTD', OTD_BLUE, 'otd_lddt']].map(([name, color, key]) => ({ name, color,
    rows: proteins.map((row) => ({ id: row.id, value: finite(row.metrics?.[key]) ? Number(row.metrics[key]) : NaN })) }));
  distribution('#results-violin', ranking, { kind: 'violin', x: 'Confidence estimate', y: 'LDDT Spearman ρ', revision, onPoint: openChartPoints });
  const calibration = proteins.filter((row) => finite(row.metrics?.otd_lddt_prediction_mean) && finite(row.metrics?.otd_lddt_target_mean))
    .map((row) => ({ id: row.id, x: Number(row.metrics.otd_lddt_prediction_mean), y: Number(row.metrics.otd_lddt_target_mean),
      value: Number(row.metrics.otd_lddt_prediction_mean) - Number(row.metrics.otd_lddt_target_mean) }));
  scatter('#calibration-scatter', [{ name: 'OTD proteins', color: OTD_BLUE, rows: calibration }], { x: 'Mean predicted error', y: 'Mean observed error', identity: true, revision, onPoint: openChartPoints });
  distribution('#calibration-histogram', [{ name: 'OTD', color: OTD_BLUE, rows: calibration }], { x: 'Predicted − observed error', y: 'Proteins', revision, onPoint: openChartPoints });
  distribution('#calibration-violin', [{ name: 'OTD', color: OTD_BLUE, rows: calibration }], { kind: 'violin', x: 'Confidence estimate', y: 'Predicted − observed error', revision, onPoint: openChartPoints });
}

async function openProteinPoint(point) {
  const id = point.id;
  if (!id) return;
  if (state.index.proteins.some((row) => row.id === id)) {
    switchView('protein');
    await withStatus(async () => {
      if (state.protein?.id !== id) await selectProtein(id);
      if (point.residue) focusResidue(point.residue, point.alignment);
      else $('.protein-overview').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  } else {
    switchView('dataset', { scroll: false });
    $('#dataset-search').value = id;
    $('#dataset-split').value = 'all';
    await selectDatasetProtein(id);
    $('#dataset-browser').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

const picker = $('#bin-picker');
picker.addEventListener('click', event => {
  if (event.target !== picker) return;
  const box = picker.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) picker.close();
});

function openChartPoints(points, node) {
  const unique = [...new Map(points.filter(point => point.id).map(point => [point.id, point])).values()];
  if (!unique.length) return;
  if (unique.length === 1 && !node.id.endsWith('-histogram')) {
    openProteinPoint(unique[0]);
    return;
  }
  const search = $('#bin-search');
  const list = $('#bin-proteins');
  const rows = new Map(datasetRows().map(row => [row.protein_id, row]));
  unique.sort((a, b) => a.id.localeCompare(b.id));
  const split = SPLITS[unique[0].split]?.name;
  $('#bin-context').textContent = [node.closest('article')?.querySelector('h3')?.textContent, split].filter(Boolean).join(' · ');
  function filter() {
    const query = search.value.trim().toLowerCase();
    const matches = unique.filter(point => point.id.toLowerCase().includes(query));
    $('#bin-count').textContent = matches.length + ' of ' + unique.length + ' proteins';
    list.replaceChildren(...matches.map(point => {
      const row = rows.get(point.id);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = point.id.toUpperCase();
      if (row?.length) {
        const length = document.createElement('small');
        length.textContent = row.length + ' aa';
        button.append(length);
      }
      button.onclick = () => {
        picker.close();
        openProteinPoint(point);
      };
      return button;
    }));
    list.scrollTop = 0;
  }
  search.value = '';
  search.oninput = filter;
  filter();
  picker.showModal();
}

function clearPaeRegion() {
  if (!state.paeRegion) return;
  state.paeRegion = false;
  $('#residue-focus').hidden = true;
  for (const viewer of [state.viewers.mean, state.viewers.confidence, state.viewers.error]) {
    viewer.plugin.managers.interactivity.lociSelects.deselectAll();
  }
}

function focusPaeRegion(x, y) {
  if (!x) return clearPaeRegion();
  const residues = new Set();
  function interval(range) {
    const clamp = n => Math.max(1, Math.min(state.protein.length, n));
    const first = clamp(Math.ceil(Math.min(...range)));
    const last = clamp(Math.floor(Math.max(...range)));
    if (first > last) {
      const nearest = clamp(Math.round((range[0] + range[1]) / 2));
      residues.add(nearest);
      return nearest;
    }
    for (let i = first; i <= last; i++) residues.add(i);
    return first === last ? first : `${first}–${last}`;
  }
  const url = new URL(location.href);
  url.searchParams.delete('residue');
  url.searchParams.delete('alignment');
  history.replaceState(null, '', url);
  state.paeRegion = true;
  $('#residue-focus').textContent = `${state.protein.id.toUpperCase()} · Measured residues ${interval(x)} · Alignment residues ${interval(y)}`;
  $('#residue-focus').hidden = false;
  highlightResidues(residues, true);
}

function focusResidue(residue, alignment, { scroll = true } = {}) {
  clearPaeRegion();
  const residues = new Set([Math.round(residue), Math.round(alignment)].filter((value) => Number.isFinite(value) && value > 0));
  const label = [...residues].join(' and ');
  $('#residue-focus').hidden = false;
  $('#residue-focus').textContent = `${state.protein.id.toUpperCase()} · residue${residues.size > 1 ? 's' : ''} ${label} highlighted in the structure`;
  const url = new URL(location.href); url.searchParams.set('protein', state.protein.id); url.searchParams.set('residue', Math.round(residue));
  if (Number.isFinite(Number(alignment)) && Number(alignment) > 0) url.searchParams.set('alignment', Math.round(alignment));
  else url.searchParams.delete('alignment');
  history.replaceState(null, '', url);
  highlightResidues(residues, scroll);
}

function highlightResidues(residues, scroll) {
  for (const viewer of [state.viewers.mean, state.viewers.confidence, state.viewers.error]) {
    const structure = viewer.plugin.managers.structure.hierarchy.current.structures[0]?.cell.obj?.data;
    if (!structure) continue;
    const elements = [];
    for (const unit of structure.units) {
      if (!Unit.isAtomic(unit)) continue;
      const positions = [];
      for (let i = 0; i < unit.elements.length; i += 1) {
        const residueIndex = unit.model.atomicHierarchy.residueAtomSegments.index[unit.elements[i]];
        if (residues.has(unit.model.atomicHierarchy.residues.auth_seq_id.value(residueIndex))) positions.push(i);
      }
      if (positions.length) elements.push({ unit, indices: OrderedSet.ofSortedArray(Int32Array.from(positions)) });
    }
    if (elements.length) {
      const loci = StructureElement.Loci(structure, elements);
      const { lociHighlights, lociSelects } = viewer.plugin.managers.interactivity;
      if (state.paeRegion) {
        lociHighlights.clearHighlights();
        lociSelects.selectOnly({ loci }, false);
      } else lociHighlights.highlightOnly({ loci });
      viewer.plugin.managers.camera.focusLoci(loci, { durationMs: 250, minRadius: 10, extraRadius: 4 });
    }
  }
  if (scroll) $('#viewer').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function proteinTable() {
  const rows = state.index.proteins.map((protein) => `<tr><th><a href="#protein" data-protein="${protein.id}">${protein.id.toUpperCase()}</a></th><td>${protein.length}</td>${scoreCells(protein.metrics.af3_lddt, protein.metrics.otd_lddt)}${scoreCells(protein.metrics.af3_pae, protein.metrics.otd_pae)}<td>${fmt(protein.metrics.epsilon_df_residue)}</td><td>${fmt(protein.metrics.epsilon_df_pair)}</td></tr>`).join('');
  $('#protein-table').innerHTML = `<thead><tr><th rowspan="2">Protein</th><th rowspan="2">Residues</th><th colspan="2">pLDDT <i class="rho">ρ</i></th><th colspan="2">pAE <i class="rho">ρ</i></th><th colspan="2">Internal consistency</th></tr><tr><th>AF3</th><th>OTD</th><th>AF3</th><th>OTD</th><th>Residue</th><th>Pair</th></tr></thead><tbody>${rows}</tbody>`;
}

async function selectProtein(id) {
  clearPaeRegion();
  state.protein = await json(`${state.modelBase}/proteins/${id}.json?t=${Date.now()}`);
  $('#residue-focus').hidden = true;
  const url = new URL(location.href);
  if (url.searchParams.get('protein') !== id) url.searchParams.delete('residue');
  url.searchParams.set('protein', id);
  history.replaceState(null, '', url);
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
  const mean = state.protein.has_mean !== false;
  const shell = $('#viewer').closest('section');
  shell.querySelector('.kicker').textContent = mean ? 'Ensemble mean' : 'AF3 reference';
  shell.querySelector('h3').textContent = mean ? 'Mean predicted structure' : 'AlphaFold 3 structure';
  shell.querySelector('.caption').textContent = mean
    ? 'Mean coordinates across the stochastic ensemble.'
    : 'Samples were not saved. OTD confidence and observed error are displayed on the aligned AF3 backbone.';
  drawProfile();
  showConsistency();
  drawMatrix('#af3-pae-matrix', state.protein.matrices.af3_pae ?? state.protein.matrices.pae, '#af3-matrix-max');
  drawMatrix('#otd-pae-matrix', state.protein.matrices.otd_pae, '#otd-matrix-max');
  $('#active-checkpoint-profile').textContent = state.checkpointId;
  $('#active-checkpoint-pae').textContent = state.checkpointId;
  document.querySelectorAll('.checkpoint-badge').forEach((badge) => {
    badge.classList.toggle('is-last', state.checkpointId === 'last');
  });
  await Promise.all([state.viewers.mean, state.viewers.confidence, state.viewers.error].map((viewer) => viewer.plugin.clear()));
  const cacheKey = Date.now();
  await Promise.all([
    state.viewers.mean.loadStructureFromUrl(assetUrl(`${state.protein.files.mean}?t=${cacheKey}`), 'pdb', false),
    state.viewers.confidence.loadStructureFromUrl(assetUrl(`${state.protein.files.otd_plddt || state.protein.files.mean}?t=${cacheKey}`), 'pdb', false),
    state.viewers.error.loadStructureFromUrl(assetUrl(`${state.protein.files.observed_error || state.protein.files.mean}?t=${cacheKey}`), 'pdb', false),
  ]);
  await Promise.all([
    applyResidueTheme(state.viewers.mean, uniformThemeProvider(
      'otd-uniform-blue', 'OTD blue', OTD_BLUE_HEX,
    )),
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
  const residue = Number(new URL(location.href).searchParams.get('residue'));
  if (state.view === 'protein' && residue > 0 && residue <= state.protein.length) {
    focusResidue(residue, Number(new URL(location.href).searchParams.get('alignment')), { scroll: false });
  }
}

async function selectCheckpoint(id) {
  const selectedModel = state.models.models.find((model) => model.id === state.modelId);
  const checkpoints = selectedModel.checkpoints || [{ id: 'best', label: 'Best', base: selectedModel.base }];
  const selected = checkpoints.find((checkpoint) => checkpoint.id === id) || checkpoints[0];
  state.checkpointId = selected.id;
  const url = new URL(location.href);
  url.searchParams.set('model', state.modelId); url.searchParams.set('checkpoint', selected.id);
  history.replaceState(null, '', url);
  state.modelBase = selected.base || selectedModel.base || `/data/models/${state.modelId}`;
  state.index = await json(`${state.modelBase}/index.json?t=${Date.now()}`);
  $('#protein-select').innerHTML = state.index.proteins.map((protein) => `<option value="${protein.id}">${protein.id.toUpperCase()} · ${protein.length} residues</option>`).join('');
  renderModel(selectedModel, state.index); globalTable(); proteinTable(); statisticalPanels();
  datasetBrowser();
  const requestedProtein = new URL(location.href).searchParams.get('protein') || state.protein?.id;
  const proteinId = state.index.proteins.some((protein) => protein.id === requestedProtein)
    ? requestedProtein : state.index.proteins[0]?.id;
  if (proteinId) await selectProtein(proteinId);
}

async function selectModel(id) {
  state.modelId = id;
  const selected = state.models.models.find((model) => model.id === id);
  const summaryOnly = Array.isArray(selected.evaluations);
  $('#checkpoint-select').parentElement.hidden = summaryOnly;
  $('#workspace').hidden = false;
  $('#confidence-summary')?.remove();
  if (summaryOnly) {
    const section = document.createElement('section');
    section.id = 'confidence-summary';
    section.className = 'section-block';
    section.style.overflowX = 'auto';
    $('#workspace-title').textContent = 'Confidence and calibration';
    $('#workspace-description').textContent = 'Best validation epoch ' + selected.bestEpoch +
      ' · Summary only. No 3D viewer export available for this run.';
    for (const evaluation of selected.evaluations) {
      const title = document.createElement('h3');
      title.textContent = evaluation.split + ' · ' + evaluation.entry + ' · ' + evaluation.proteins + ' proteins';
      const table = document.createElement('table');
      table.innerHTML = '<thead><tr><th>Metric</th><th>Model</th><th>Spearman</th><th>Pearson</th><th>MAE</th><th>Bias</th></tr></thead>';
      const body = table.createTBody();
      for (const [label, metric] of [['pLDDT', evaluation.plddt], ['pAE (Å)', evaluation.pae]]) {
        for (const key of ['af3', 'otd']) {
          const row = body.insertRow();
          const values = ['rho', 'pearson', 'mae', 'bias'].map(name => metric[key][name]?.toFixed(4) ?? '—');
          for (const value of [label, key.toUpperCase(), ...values]) row.insertCell().textContent = value;
        }
      }
      section.append(title, table);
    }
    if (!selected.evaluations.length) section.textContent = 'No completed confidence evaluation yet.';
    $('#workspace').before(section);
    state.protein = null;
    renderModel(selected);
    switchView(state.view, {updateUrl:false, scroll:false});
    const url = new URL(location.href);
    url.searchParams.set('model', id);
    history.replaceState(null, '', url);
    return;
  }
  state.protein = null;
  switchView(location.hash.slice(1), { updateUrl: false, scroll: false });
  if (!state.viewers?.mean) await setupViewers();
  const checkpoints = selected.checkpoints || [{ id: 'best', label: 'Best', base: selected.base }];
  $('#checkpoint-select').innerHTML = checkpoints.map((checkpoint) => `<option value="${checkpoint.id}">${checkpoint.label}</option>`).join('');
  const requestedCheckpoint = state.checkpointId || new URL(location.href).searchParams.get('checkpoint');
  const checkpointId = checkpoints.some((checkpoint) => checkpoint.id === requestedCheckpoint)
    ? requestedCheckpoint : checkpoints[0].id;
  $('#checkpoint-select').value = checkpointId;
  await selectCheckpoint(checkpointId);
}

async function loadModels(preferredId = state.modelId || new URL(location.href).searchParams.get('model')) {
  state.models = await json(`/data/models/index.json?t=${Date.now()}`);
  $('#model-select').innerHTML = state.models.models.map((model) => `<option value="${model.id}">${model.label}</option>`).join('');
  const selectedId = state.models.models.some((model) => model.id === preferredId)
    ? preferredId
    : state.models.models.filter((model) => model.architecture === 'sparse_otd_transformer' && model.evaluatedProteins >= 50)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id || state.models.models[0]?.id;
  if (!selectedId) {
    $('#workspace-title').textContent = 'No models available';
    $('#workspace-description').textContent = 'Refresh after an experiment has saved its first checkpoint.';
    return;
  }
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

const VIEWS = {
  home: ['Home', ''],
  dataset: ['Dataset', 'Explore dataset composition and browse AF3 structures across the training, validation and test splits.'],
  model: ['Model', 'Explore how AF3 features become backbone samples, compare learning curves and inspect the objective for this run.'],
  protein: ['Protein inspection', 'Compare OTD confidence with observed error, inspect directional pAE and explore ensemble consistency.'],
};

function switchView(name, { updateUrl = true, scroll = true } = {}) {
  const view = Object.hasOwn(VIEWS, name) ? name : 'home';
  $('#analysis-workspace').hidden = view === 'home';
  state.view = view;
  document.querySelectorAll('.workspace-panel').forEach((panel) => { panel.hidden = panel.id !== `panel-${view}`; });
  document.querySelectorAll('[data-view]').forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  if (updateUrl && location.hash !== `#${view}`) history.pushState(null, '', `#${view}`);
  if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
  if (view === 'home') {
    homeViewer ??= initHome({ createViewer, applyResidueTheme, uniformThemeProvider });
    homeViewer.then(viewer => viewer?.plugin.canvas3d?.requestResize());
    return;
  }
  const summary = $('#confidence-summary');
  if (summary) {
    summary.hidden = view === 'model';
    $('#workspace').hidden = !summary.hidden;
    if (!summary.hidden) {
      $('#workspace-title').textContent = 'Confidence and calibration';
      $('#workspace-description').textContent = 'Evaluation export pending. Training progress is available under Model.';
      return;
    }
  }
  $('#workspace-title').textContent = VIEWS[view][0];
  $('#workspace-description').textContent = VIEWS[view][1];
  if (!state.models && !loadingModels) {
    loadingModels = withStatus(loadModels).finally(() => { loadingModels = null; });
  }
  requestAnimationFrame(() => {
    Object.values(state.viewers).forEach((viewer) => viewer.plugin.canvas3d?.requestResize());
    resizeCharts();
    if (state.protein && view === 'protein') { drawProfile(); showConsistency(); }
  });
}

function datasetRows() {
  const entries = Object.entries(state.index?.dataset_statistics || {}).flatMap(([split, rows]) =>
    (rows || []).map((row) => ({ ...row, split })));
  return entries.length ? entries : (state.index?.proteins || []).map((row) => ({
    protein_id: row.id, length: row.length, split: 'evaluation', structure: null,
  }));
}

function datasetBrowser() {
  const rows = datasetRows();
  const excluded = rows.filter(row => row.excluded_from_training).map(row => row.protein_id).sort();
  $('.dataset-method').hidden = rows.length !== 2432 || excluded.join() !== '5r40,7xab';
  $('#dataset-counts').innerHTML = Object.entries(SPLITS).map(([split, style]) => {
    const count = rows.filter(row => row.split === split && !row.excluded_from_training).length;
    return `<button type="button" class="dataset-count" style="--split:${style.color}" data-toggle-split="${split}" aria-pressed="true"><span>${style.name}</span><b>${count.toLocaleString('en-US')}</b></button>`;
  }).join('');
  state.datasetLimit = 80;
  renderDatasetList();
  const requestedDatasetId = new URL(location.href).searchParams.get('datasetProtein') || state.datasetProteinId;
  const selected = rows.find((row) => row.protein_id === requestedDatasetId)
    || rows.find((row) => row.structure) || rows[0];
  if (selected) selectDatasetProtein(selected.protein_id);
}

function renderDatasetList() {
  const query = $('#dataset-search').value.trim().toLowerCase();
  const split = $('#dataset-split').value;
  const rows = datasetRows().filter((row) => (split === 'all' || row.split === split)
    && row.protein_id.toLowerCase().includes(query));
  const visible = rows.slice(0, state.datasetLimit);
  $('#dataset-match-count').textContent = `${rows.length.toLocaleString()} proteins · ${visible.length.toLocaleString()} shown`;
  $('#dataset-list').innerHTML = visible.map((row) => `<button type="button" class="dataset-protein${state.datasetProteinId === row.protein_id ? ' is-selected' : ''}" data-dataset-protein="${escapeHtml(row.protein_id)}" aria-pressed="${state.datasetProteinId === row.protein_id}"><span><b>${escapeHtml(row.protein_id.toUpperCase())}</b><small style="color:${SPLITS[row.split]?.color || 'inherit'}">${escapeHtml(row.split)}${row.excluded_from_training ? ' · excluded' : ''}</small></span><span>${row.length} aa</span></button>`).join('')
    + (rows.length > visible.length ? '<button class="load-more" type="button" data-load-more>Show more proteins</button>' : '')
    + (!rows.length ? '<p class="empty-note">No proteins match this search.</p>' : '');
}

async function selectDatasetProtein(id) {
  state.datasetProteinId = id;
  const url = new URL(location.href); url.searchParams.set('datasetProtein', id); history.replaceState(null, '', url);
  renderDatasetList();
  const row = datasetRows().find((entry) => entry.protein_id === id);
  if (!row) return;
  $('#dataset-protein-title').textContent = id.toUpperCase();
  $('#dataset-protein-meta').textContent = `${row.length} residues · ${row.split}${finite(row.resolution_angstrom) ? ` · ${fmt(row.resolution_angstrom, 2)} Å resolution` : ''}`;
  if (finite(row.af3_mean_plddt)) $('#dataset-protein-meta').textContent += ' · Mean AF3 Cα pLDDT ' + fmt(row.af3_mean_plddt, 1);
  $('#inspect-dataset-protein').hidden = !state.index.proteins.some((protein) => protein.id === id);
  $('#dataset-structure-status').textContent = 'Loading structure…';
  state.datasetLoad = (state.datasetLoad || Promise.resolve()).catch(() => {}).then(async () => {
    if (state.datasetProteinId !== id) return;
    const viewer = state.viewers.dataset;
    let structure = row.structure;
    if (!structure && state.index.proteins.some((protein) => protein.id === id)) {
      const payload = await json(`${state.modelBase}/proteins/${id}.json`);
      structure = payload.files.af3;
    }
    if (state.datasetProteinId !== id) return;
    await viewer.plugin.clear();
    if (!structure) {
      $('#dataset-structure-status').textContent = 'AF3 structure unavailable in this export.';
      return;
    }
    await viewer.loadStructureFromUrl(assetUrl(structure), 'pdb', false);
    await applyResidueTheme(viewer, uniformThemeProvider('dataset-af3', 'AF3 backbone', OTD_BLUE_HEX));
    if (state.datasetProteinId === id) $('#dataset-structure-status').textContent = 'AF3 backbone · drag to rotate, scroll to zoom.';
    viewer.plugin.canvas3d?.requestResize();
  }).catch((error) => {
    if (state.datasetProteinId === id) $('#dataset-structure-status').textContent = 'Unable to load this structure.';
    console.error(error);
  });
  await state.datasetLoad;
}

async function withStatus(action) {
  $('#workspace-status').hidden = false;
  $('#workspace-status').textContent = 'Loading experiment…';
  try { await action(); $('#workspace-status').hidden = true; }
  catch (error) { $('#workspace-status').textContent = error.message; console.error(error); }
}

let loadingModels;
let homeViewer;
async function init() {
  if (import.meta.env.DEV) {
    try {
      const response = await fetch('/api/refresh-runs');
      if (response.ok) $('#refresh-picker').hidden = false;
    } catch (_) {
      // A local server can still be used without the ingestion endpoint.
    }
  }
  switchView(location.hash.slice(1), { updateUrl: false, scroll: false });
}

$('#model-select').addEventListener('change', (event) => withStatus(() => selectModel(event.target.value)));
$('#checkpoint-select').addEventListener('change', (event) => withStatus(() => selectCheckpoint(event.target.value)));
$('#protein-select').addEventListener('change', (event) => withStatus(() => selectProtein(event.target.value)));
$('#reset-view').addEventListener('click', () => {
  clearPaeRegion();
  state.viewers.mean?.plugin.managers.camera.reset(undefined, 250);
});
$('#reset-confidence-view').addEventListener('click', () => state.viewers.confidence?.plugin.managers.camera.reset(undefined, 250));
$('#reset-error-view').addEventListener('click', () => state.viewers.error?.plugin.managers.camera.reset(undefined, 250));
$('#refresh-models').addEventListener('click', refreshModels);
$('#protein-table').addEventListener('click', (event) => { const link = event.target.closest('[data-protein]'); if (link) { event.preventDefault(); switchView('protein'); withStatus(() => selectProtein(link.dataset.protein)); } });
window.addEventListener('resize', resizeCharts);
document.addEventListener('click', (event) => { const reset = event.target.closest('[data-reset-chart]'); if (reset) resetChart(`#${reset.dataset.resetChart}`); });
document.querySelectorAll('[data-view]').forEach((tab) => tab.addEventListener('click', () => switchView(tab.dataset.view)));
$('.floating-navigation').addEventListener('keydown', (event) => {
  const tabs = [...document.querySelectorAll('[data-view]')];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus(); switchView(tabs[next].dataset.view);
});
window.addEventListener('popstate', () => switchView(location.hash.slice(1), { updateUrl: false }));
$('#scatter-metric').addEventListener('change', () => {
  datasetCharts(true);
});
$('#dataset-counts').addEventListener('click', event => {
  const button = event.target.closest('[data-toggle-split]');
  if (!button) return;
  const split = button.dataset.toggleSplit;
  if (!hiddenSplits.delete(split)) {
    if (hiddenSplits.size === Object.keys(SPLITS).length - 1) return;
    hiddenSplits.add(split);
  }
  button.setAttribute('aria-pressed', String(!hiddenSplits.has(split)));
  datasetCharts();
});
for (const id of ['#dataset-search', '#dataset-split']) $(id).addEventListener('input', () => { state.datasetLimit = 80; renderDatasetList(); });
$('#dataset-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-dataset-protein]');
  if (button) selectDatasetProtein(button.dataset.datasetProtein);
  if (event.target.closest('[data-load-more]')) { state.datasetLimit += 80; renderDatasetList(); }
});
$('#inspect-dataset-protein').addEventListener('click', () => { switchView('protein'); withStatus(() => selectProtein(state.datasetProteinId)); });
$('#reset-dataset-view').addEventListener('click', () => state.viewers.dataset?.plugin.managers.camera.reset(undefined, 250));
$('.wordmark').addEventListener('click', event => {
  event.preventDefault();
  switchView('home');
});
init();
