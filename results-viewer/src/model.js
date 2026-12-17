import katex from 'katex';
import renderMathInElement from 'katex/contrib/auto-render';
import { chart } from './charts.js';
import { architecture } from './architecture.js';

const $ = selector => document.querySelector(selector);
const metrics = [
  ['scoring_objective', 'Total objective', 'Sum of weighted terms. The lowest validation objective selects the checkpoint.'],
  ['weighted_coordinate_score', 'Coordinate Energy Score', 'Weighted multiscale score for the distribution of backbone displacements.'],
  ['weighted_backbone_geometry', 'Backbone geometry', 'Weighted absolute distance error across peptide links, scaled by 10 Å.'],
  ['weighted_confidence', 'Confidence', 'Weighted sum of local and pair error and ranking penalties.'],
  ['confidence_local_mae_scaled', 'Local error', 'Unweighted mean absolute error in units of 10 pLDDT points.'],
  ['confidence_local_rank', 'Local ranking', 'Unweighted ranking penalty for residue errors. Lower is better.'],
  ['confidence_pae_mae_scaled', 'Pair error', 'Unweighted mean absolute aligned error in units of 5 Å.'],
  ['confidence_pae_rank', 'Pair ranking', 'Unweighted ranking penalty for directional pair errors. Lower is better.'],
  ['peptide_cn_mae', 'Peptide C–N MAE (Å)', 'Absolute error of the ensemble mean C–N distance between linked residues.'],
  ['ca_link_mae', 'Cα link MAE (Å)', 'Absolute error of the ensemble mean distance between consecutive α-carbons.'],
  ['rms_spread', 'RMS spread (Å)', 'Ensemble spread per coordinate. Larger values indicate greater dispersion.'],
];
const fmt = value => Number.isFinite(value) ? value.toFixed(5) : '—';

function exportEpochs(id, history, fields, best, weight) {
  const csv = [['epoch','split','best_validation_checkpoint','learning_rate','confidence_weight', ...fields.map(([key]) => key)]];
  for (const row of history) {
    for (const split of ['training', 'validation']) {
      const prefix = split === 'training' ? '' : 'validation_';
      csv.push([row.epoch, split, row === best, row.learning_rate, weight, ...fields.map(([key]) => row[prefix + key])]);
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv.map(row => row.join(',')).join('\r\n')], {type:'text/csv;charset=utf-8'}));
  link.download = id + '-epochs.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function trainingPanel(id, history, weight) {
  const select = $('#loss-metric');
  const previous = select.value;
  const fields = metrics.filter(([key]) => history.some(row => Number.isFinite(row[key]) && Number.isFinite(row['validation_' + key])));
  const best = history.reduce((a,b) => a.validation_scoring_objective <= b.validation_scoring_objective ? a : b);
  const last = history.at(-1);
  select.replaceChildren(...fields.map(([key,label]) => new Option(label, key)));
  if (fields.some(([key]) => key === previous)) select.value = previous;
  $('#download-epochs').onclick = () => exportEpochs(id, history, fields, best, weight);
  function update() {
    const [key, label, description] = fields.find(([name]) => name === select.value);
    const validation = 'validation_' + key;
    $('#metric-description').textContent = description;
    const series = [['Training',key,'#666666'], ['Validation',validation,'#dc143c']];
    const traces = series.map(([name,field,color]) => ({
      type: 'scatter', mode: 'lines+markers', name, x: history.map(row => row.epoch),
      y: history.map(row => row[field]), line: { color, width: 2 }, marker: {size: 4},
      hovertemplate: name + ' %{y:.5f}<extra></extra>',
    }));
    traces.push({type:'scatter', mode:'markers', name:'Best checkpoint', x:[best.epoch], y:[best[validation]],
      marker:{color:'#4169e1',size:10,symbol:'diamond'}, hoverinfo:'skip'});
    chart('#loss-chart', traces, {x:'Epoch', y:label, revision:id + key, boundedZoom:true,
      layout:{hovermode:'x unified', legend:{orientation:'h',x:0,y:1.04,yanchor:'bottom',font:{size:11}}, margin:{l:55,r:12,t:52,b:49}}});
    const cells = row => '<td>' + fmt(row[key]) + '</td><td>' + fmt(row[validation]) + '</td>';
    $('#epoch-summary').innerHTML = '<table><thead><tr><th>Checkpoint</th><th>Training</th><th>Validation</th></tr></thead><tbody>' +
      '<tr><th>Best · ' + best.epoch + '</th>' + cells(best) + '</tr><tr><th>Latest · ' + last.epoch + '</th>' + cells(last) + '</tr></tbody></table>';
    $('#epoch-log summary').textContent = 'Epoch log · ' + history.length + ' epochs';
    $('#epoch-table').innerHTML = '<thead><tr><th>Epoch</th><th>Learning rate</th><th>Training</th><th>Validation</th><th>Gap</th></tr></thead><tbody>' +
      history.map(row => '<tr class="' + (row === best ? 'best-epoch' : '') + '"><th>' + row.epoch + (row === best ? ' · Best' : '') +
        '</th><td>' + (row.learning_rate?.toExponential(1) ?? '—') + '</td>' + cells(row) +
        '<td>' + fmt(row[validation] - row[key]) + '</td></tr>').join('') + '</tbody>';
  }
  select.onchange = update;
  update();
}

function objective(config, weight) {
  const section = $('#loss-math');
  if (!section.dataset.rendered) {
    renderMathInElement(section, {delimiters:[{left:'$$', right:'$$', display:true},{left:'$',right:'$',display:false}]});
    section.dataset.rendered = 'true';
  }
  const render = (selector, tex) => katex.render(tex, $(selector), {displayMode:true});
  const w = config.coordinate_es_family_weights;
  render('#run-equation', '\\mathcal L_\\theta = ' + config.lambda_coordinate_score + '\\,E_{\\rm coord} + ' +
    config.lambda_backbone_geometry + '\\,G + ' + weight.toFixed(2) + '\\,C');
  const terms = [[w.marginal, 'E_1'], [w.intermediate / 2, '(E_4+E_{16})'],
    [w.global, 'E_{\\rm all}'], [w.spatial, 'E_{\\rm near}'], [w.relative, 'E_{\\rm rel}']];
  render('#scale-equation', 'E_{\\rm coord}=' + terms.filter(([value]) => value)
    .map(([value, term]) => value + term).join('+'));
  $('#confidence-full').hidden = Boolean(config.confidence_rank_only);
  $('#confidence-rank').hidden = !config.confidence_rank_only;
  $('#weight-note').textContent = (weight ? 'Confidence weight λ = ' + weight.toFixed(2) + '.' : 'The baseline disables confidence supervision.') +
    ' Compare total loss within a run. Changing λ changes the scale of the objective.';
}

export function renderModel(model, index = {}) {
  const config = { ...index.model_configuration, ...model.training?.config };
  const history = model.training?.history ?? (index.training_losses?.history || []).map(row => ({
    epoch: row.epoch, scoring_objective: row.train, validation_scoring_objective: row.validation,
  }));
  const weight = config.lambda_confidence ?? 0;
  const minimal = config.architecture === 'minimal_otd';
  const simple = config.architecture === 'simple_otd';
  const direct = simple || minimal || config.architecture === 'direct_af3_otd';
  architecture($('#architecture-graph'), config);
  $('#model-architecture').textContent = simple ? 'Simple OTD' : minimal ? 'Minimal OTD' : direct ? 'Direct AF3 · OTD' : config.architecture || 'OTD';
  const facts = [
    ['Parameters', config.parameter_count?.toLocaleString('en-US')],
    simple ? ['Single / pair projection', Math.floor(config.hidden_dim / 2) + ' / ' + Math.ceil(config.hidden_dim / 2)]
      : ['Residue / pair width', config.node_dim && config.node_dim + ' / ' + config.edge_dim],
    ['Global / local latent', direct && config.otd_latent_dim + ' / ' + config.local_otd_latent_dim],
    ['Regional heads', config.regional_heads],
    ['Train / validation samples', config.training_samples && config.training_samples + ' / ' + config.validation_samples],
    ['Epochs', config.epochs && history.length + ' / ' + config.epochs],
    ['Initial learning rate', config.learning_rate?.toExponential()],
    ['Confidence weight', direct && weight.toFixed(2)],
  ];
  $('#model-facts').replaceChildren(...facts.filter(([,v]) => v != null && v !== false).map(([label,value]) => {
    const box = document.createElement('div');
    box.append(document.createElement('dt'),document.createElement('dd'));
    box.firstChild.textContent = label;
    box.lastChild.textContent = value;
    return box;
  }));
  $('#training-panel').hidden = !history.length;
  if (history.length) trainingPanel(model.id, history, weight);
  $('#loss-math').hidden = !config.coordinate_es_family_weights || !direct;
  if (!$('#loss-math').hidden) objective(config, weight);
}
