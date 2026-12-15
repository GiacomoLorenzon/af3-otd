// Shared interactive plots. Hidden workspaces render only when they become visible.
const plotly = import('plotly.js-cartesian-dist-min').then((module) => module.default);
const specs = new Map();
const blue = '#1769e0';
const axis = (title) => ({ title: { text: title, font: { size: 12 }, standoff: 12 },
  tickfont: { size: 11 }, nticks: 5, automargin: true, ticks: 'outside', ticklen: 4,
  gridcolor: 'rgba(17,17,17,0.06)', zeroline: false, linecolor: '#d8d8d1', showline: true });
let resizeFrame;
const observer = new ResizeObserver(() => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(resizeCharts);
});

// Keep the initial extent and at least one twelfth of each numeric axis visible.
function boundZoom(node, Plotly) {
  const limits = {};
  for (const key of ['xaxis', 'yaxis']) {
    const axis = node._fullLayout[key];
    if (!axis.fixedrange && axis.type === 'linear') limits[key] = [...axis.range];
  }
  node.on('plotly_relayout', () => {
    const changes = {};
    for (const [key, [min, max]] of Object.entries(limits)) {
      const [left, right] = node._fullLayout[key].range;
      const span = max - min;
      const width = Math.min(span, Math.max(span / 12, right - left));
      const start = Math.max(min, Math.min(max - width, (left + right - width) / 2));
      if (Math.abs(start - left) > span * 1e-8 || Math.abs(start + width - right) > span * 1e-8) {
        changes[key + '.range'] = [start, start + width];
      }
    }
    if (Object.keys(changes).length) Plotly.relayout(node, changes);
  });
}

async function render(spec) {
  const { node } = spec;
  if (!node.isConnected || !node.clientWidth || !node.getClientRects().length) return;
  const Plotly = await plotly;
  if (spec !== specs.get(node) || !node.clientWidth || !node.getClientRects().length) return;
  const height = spec.matrix ? Math.max(270, Math.min(node.clientWidth, 520)) : node.clientHeight || 330;
  if (spec.matrix && node.style.height !== `${height}px`) node.style.height = `${height}px`;
  if (!spec.dirty) {
    if (node._fullLayout && (Math.abs(node._fullLayout.width - node.clientWidth) > 1 || Math.abs(node._fullLayout.height - height) > 1)) {
      try { await Plotly.Plots.resize(node); }
      catch (error) { if (node.clientWidth && node.getClientRects().length) throw error; }
    }
    return;
  }
  spec.dirty = false;
  if (spec.boundedZoom) node.removeAllListeners?.('plotly_relayout');
  await Plotly.react(node, spec.traces, {
    autosize: true, height, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'CMU Sans Serif, sans-serif', color: '#55554f', size: 12 },
    margin: { l: 62, r: 18, t: 40, b: 62 }, xaxis: axis(spec.x), yaxis: axis(spec.y),
    legend: { orientation: 'h', x: 0, y: 1.15, font: { size: 11 }, itemclick: 'toggle', itemdoubleclick: 'toggleothers' },
    hoverlabel: { bgcolor: '#fff', font: { size: 12, color: '#222' }, bordercolor: '#d8d8d1' },
    dragmode: 'zoom', hovermode: 'closest', uirevision: spec.revision,
    ...spec.layout,
    xaxis: { ...axis(spec.x), ...spec.layout.xaxis },
    yaxis: { ...axis(spec.y), ...spec.layout.yaxis },
  }, {
    responsive: true, scrollZoom: true, displaylogo: false, displayModeBar: 'hover',
    modeBarButtonsToRemove: ['lasso2d', 'select2d', 'toImage'],
  });
  if (spec !== specs.get(node)) return;
  if (spec.boundedZoom) boundZoom(node, Plotly);
  if (spec.onRegion) {
    // Only a box zoom selects residues. Wheel zoom and panning stay local.
    let boxZoom = false;
    node.onpointerdown = event => {
      boxZoom = event.target.classList.contains('nsewdrag') && node._fullLayout.dragmode === 'zoom' && !event.shiftKey;
    };
    node.onwheel = () => { boxZoom = false; };
    node.removeAllListeners('plotly_relayout');
    node.on('plotly_relayout', changes => {
      if (changes['xaxis.autorange'] || changes['yaxis.autorange']) spec.onRegion(null);
      else if (boxZoom && 'xaxis.range[0]' in changes && 'yaxis.range[0]' in changes) {
        spec.onRegion(node._fullLayout.xaxis.range, node._fullLayout.yaxis.range);
      }
      boxZoom = false;
    });
  }
  node.removeAllListeners?.('plotly_click');
  if (spec.onPoint) node.on('plotly_click', (event) => {
    const point = event.points?.[0];
    if (!point) return;
    const indices = point.pointNumbers || point.pointIndices;
    const items = spec.matrix ? [{ id: spec.protein, residue: point.x, alignment: point.y }] : indices ? indices.map((index) => point.data.customdata?.[index]).filter(Boolean)
      : point.customdata ? [point.customdata] : [];
    if (items.length) spec.onPoint(items, node);
  });
}

export function chart(target, traces, { x = '', y = '', revision = '', onPoint, onRegion, layout = {}, matrix = false, protein, boundedZoom = false } = {}) {
  const node = typeof target === 'string' ? document.querySelector(target) : target;
  if (!node) return;
  if (!specs.has(node)) observer.observe(node);
  const spec = { node, traces, x, y, revision, onPoint, onRegion, layout, matrix, protein, boundedZoom, dirty: true };
  specs.set(node, spec);
  render(spec).catch((error) => { node.textContent = 'Unable to display this chart.'; console.error(error); });
}

export function resizeCharts() {
  for (const spec of specs.values()) render(spec).catch(console.error);
}

export async function resetChart(target) {
  const node = typeof target === 'string' ? document.querySelector(target) : target;
  if (!node?._fullLayout) return;
  const layout = specs.get(node)?.layout;
  const ranges = layout?.xaxis?.range && layout?.yaxis?.range;
  await (await plotly).relayout(node, ranges
    ? { 'xaxis.range': [...layout.xaxis.range], 'yaxis.range': [...layout.yaxis.range] }
    : { 'xaxis.autorange': true, 'yaxis.autorange': true });
}

export function scatter(target, groups, options) {
  const traces = groups.map((group) => {
    const rows = group.rows.filter((row) => Number.isFinite(row.x) && Number.isFinite(row.y));
    return { type: 'scatter', mode: 'markers', name: `${group.name} · ${rows.length}`,
      x: rows.map((row) => row.x), y: rows.map((row) => row.y), customdata: rows,
      text: rows.map((row) => options.pointLabel?.(row) || row.id?.toUpperCase() || row.label || ''),
      marker: { color: group.color || blue, size: options.markerSize ?? 7, opacity: .7, line: { color: '#fff', width: .6 } },
      hovertemplate: `<b>%{text}</b><br>${options.x}: %{x:.3g}<br>${options.y}: %{y:.3g}<extra>%{fullData.name}</extra>` };
  });
  if (options.identity) {
    const values = groups.flatMap((group) => group.rows.flatMap((row) => [row.x, row.y])).filter(Number.isFinite);
    const high = Math.max(.01, ...values) * 1.05;
    traces.push({ type: 'scatter', mode: 'lines', name: 'Predicted = observed', x: [0, high], y: [0, high],
      line: { color: '#99998f', width: 1.2, dash: 'dot' }, hoverinfo: 'skip' });
  }
  chart(target, traces, options);
}

export function distribution(target, groups, { kind = 'histogram', ...options }) {
  const all = groups.flatMap((group) => group.rows.map((row) => row.value)).filter(Number.isFinite);
  const low = all.length ? Math.min(...all) : 0, high = all.length ? Math.max(...all) : 1;
  const step = (high - low) / 16 || 1;
  const traces = groups.map((group) => {
    const rows = group.rows.filter((row) => Number.isFinite(row.value));
    const common = { name: `${group.name} · ${rows.length}`, customdata: rows,
      marker: { color: group.color || blue, size: 4, opacity: options.boundedZoom ? 1 : .65 },
      line: { color: group.color || blue, width: 1.5 } };
    if (kind === 'violin') return { ...common, type: 'violin',
      text: rows.map((row) => row.id?.toUpperCase() || ''),
      marker: { color: group.color || blue, size: options.markerSize ?? 3.5, opacity: .35 },
      x: rows.map(() => group.name), y: rows.map((row) => row.value),
      points: 'all', jitter: .35, pointpos: 0, spanmode: 'hard', scalemode: 'width',
      box: { visible: true, width: .12 }, meanline: { visible: true },
      fillcolor: group.fill || 'rgba(23,105,224,0.12)',
      hovertemplate: '<b>%{text}</b><br>%{y:.4g}<extra>%{fullData.name}</extra>' };
    return { ...common, type: 'histogram', x: rows.map((row) => row.value), opacity: options.boundedZoom ? .9 : .68,
      autobinx: false, xbins: { start: low - step * .01, end: high + step, size: step },
      hovertemplate: `${options.x}: %{x:.4g}<br>${options.y}: %{y}<extra>%{fullData.name}</extra>` };
  });
  chart(target, traces, { ...options, layout: { barmode: 'overlay', bargap: .08, ...(options.layout || {}) } });
}

export function profile(target, series, options) {
  chart(target, series.filter((item) => item.values?.length).map((item) => ({
    type: 'scatter', mode: 'lines+markers', name: item.name,
    x: item.values.map((_, index) => index + 1), y: item.values,
    customdata: item.values.map((_, index) => ({ id: options.protein, residue: index + 1 })),
    line: { color: item.color || blue, width: 1.6, dash: item.dash || 'solid' },
    marker: { size: 3, color: item.color || blue },
    hovertemplate: '<b>Residue %{x}</b><br>%{y:.4g}<extra>%{fullData.name}</extra>',
  })), { ...options, x: 'Residue', y: options.y });
}

export function matrix(target, values, options) {
  const stride = Math.max(1, Math.ceil(options.length / (values?.length || 1)));
  const residues = (values || []).map((_, index) => index * stride + 1);
  chart(target, values?.length ? [{ type: 'heatmap', z: values, x: residues, y: residues,
    showscale: false, zmin: 0, zmax: options.max, colorscale: options.colorscale,
    hovertemplate: 'Alignment residue %{y}<br>Measured residue %{x}<br>%{z:.3g}<extra></extra>',
  }] : [], { ...options, matrix: true, x: 'Measured residue', y: 'Alignment residue',
    layout: { margin: { l: 58, r: 14, t: 14, b: 54 }, showlegend: false,
      xaxis: { constrain: 'domain' },
      yaxis: { autorange: 'reversed', scaleanchor: 'x', scaleratio: 1, constrain: 'domain' },
      annotations: values?.length ? [] : [{text:'Not available in this export',showarrow:false,x:.5,y:.5,xref:'paper',yref:'paper'}] },
  });
}
