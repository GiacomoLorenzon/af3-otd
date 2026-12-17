function simpleGraph({ hidden_dim: width, local_otd_latent_dim: local, flow_steps: steps }, block, link) {
  const single = Math.floor(width / 2);
  const pair = width - single;
  function operator(x, y, label, description, signal = false) {
    const w = Math.max(20, label.length * 8 + 10);
    return `<g transform="translate(${x} ${y})" class="net-op${signal ? ' signal' : ''}">
      <title>${description}</title>
      <rect x="${-w / 2}" y="-10" width="${w}" height="20" rx="10"/>
      <text y="4">${label}</text>
    </g>`;
  }
  return `
    <g class="net-label"><text x="300" y="20">FROZEN AF3 FEATURES</text><text x="750" y="20" fill="#3057c7">STOCHASTIC INPUT</text></g>
    ${link('M150 97V142')}${link('M450 97V142')}${link('M450 197V242')}
    <path class="net-link" d="M150 197V322H450V297"/>
    ${link('M300 322V353')}
    <path class="net-link" d="M300 408V436H150 M300 436H450"/>
    <circle cx="300" cy="436" r="3" fill="#747975"/>
    ${link('M150 436V461')}${link('M450 436V461')}
    ${link('M750 97V461',true)}${link('M566 490H631',true)}
    ${link('M750 517V561',true)}${link('M750 616V690H569',true)}
    ${link('M150 517V661')}${link('M334 690H269',true)}
    ${link('M150 717V851')}${link('M266 880H333')}${link('M564 880H631')}${link('M450 807V851')}
    ${operator(150,117,'N','Normalise single features')}
    ${operator(450,117,'N','Normalise pair features')}
    ${operator(450,217,'μ','Mean over valid partners')}
    ${operator(300,322,'∥','Concatenate single and pooled pair features')}
    ${operator(380,436,'W','Project features to shift and slope')}
    ${operator(220,436,'W','Project features before GELU')}
    ${operator(750,400,'∫','Integrate the conditioned velocity field',true)}
    ${operator(750,537,'−μ','Subtract the pilot mean',true)}
    ${operator(750,653,'W','Map centred codes to gate logits',true)}
    ${operator(660,690,'2σ','Scale the sigmoid so a zero logit gives a unit gate',true)}
    ${operator(300,690,'⊙','Multiply hidden features and gates element by element',true)}
    ${operator(150,782,'W','Project gated features to six rigid transform parameters')}
    ${operator(300,880,'R, t','Rotation and translation')}
    ${operator(600,880,'× K','Collect K transformed backbones')}
    ${block(150,70,232,'AF3 single','L × 384','Each of the L residues has 384 frozen AF3 features.')}
    ${block(450,70,232,'AF3 pair','L × L × 128','Each ordered residue pair has 128 frozen AF3 features.')}
    ${block(750,70,232,'Local noise','L × ' + local,'Each ensemble member starts with independent noise at each residue.', 'noise')}
    ${block(150,170,232,'Single projection','384 → ' + single + ' · GELU','Normalise each residue vector, then apply a linear projection and GELU.')}
    ${block(450,170,232,'Pair projection','128 → ' + pair + ' · GELU','Normalise and project each pair separately before averaging over partners.')}
    ${block(450,270,232,'Masked mean pooling','L × L × ' + pair + ' → L × ' + pair,'Average each row over valid partner residues. Padding contributes neither features nor weight.')}
    ${block(300,382,232,'Concatenate',single + ' single + ' + pair + ' pair = ' + width,'The same vector feeds the hidden layer and conditions the local OTD flow. Both branches use single and pair features.')}
    ${block(450,490,232,'Flow conditioning',width + ' → ' + local + ' shift + ' + local + ' slope','A linear map predicts a shift and a slope for each local channel. These adjust the velocity at every integration step.')}
    ${block(750,490,232,'Conditional OTD flow',steps + ' steps · L × ' + local,'The flow transports each local draw using the residue-specific shift and slope.', 'noise')}
    ${block(150,490,232,'Hidden layer',width + ' → ' + width + ' · GELU','A linear layer and GELU mix the single and pooled pair features before gating.', 'layer')}
    ${block(750,590,232,'Centre local codes','16 pilot draws','Subtract the mean of 16 fixed pilot draws transported through the same conditional flow.', 'noise')}
    ${block(450,690,232,'Gate · 2σ(logits)',local + ' → ' + width,'Project the centred codes to one logit per hidden channel. At zero, 2σ(0) = 1 leaves the channel unchanged. Negative logits attenuate it and positive logits amplify it by a factor below two.', 'noise')}
    ${block(150,690,232,'Apply gate','Hidden × gate · L × ' + width,'Multiply the hidden features by the gate channel by channel before the output projection.', 'layer')}
  `;
}

function directArchitecture(target, config) {
  const simple = config.architecture === 'simple_otd';
  const name = simple ? 'Simple OTD' : config.architecture === 'minimal_otd' ? 'Minimal OTD' : 'Direct AF3';
  const minimal = config.architecture === 'minimal_otd';
  const { node_dim: d, edge_dim: p, regional_heads: heads, flow_steps: steps,
    otd_latent_dim: g, local_otd_latent_dim: l } = config;
  const joined = d + g + l * (1 + heads);
  const nodes = [];
  function block(x, y, w, title, shape, info, kind = '') {
    const id = nodes.push({ title, info }) - 1;
    return `<g transform="translate(${x} ${y})" class="net-block ${kind}" data-node="${id}"
        role="button" tabindex="0" aria-label="${escape(title + ', ' + shape)}" aria-pressed="false">
      <rect x="${-w/2}" y="-26" width="${w}" height="52" rx="9"/>
      <text y="-3">${escape(title)}</text><text class="net-shape" y="15">${escape(shape)}</text>
    </g>`;
  }
  function link(path, stochastic = false) {
    return `<path class="net-link ${stochastic ? 'signal' : ''}" d="${path}" marker-end="url(#net-${stochastic ? 'blue' : 'grey'})"/>`;
  }
  const layer = (i, y) => block(130, y, 222, 'Linear ' + i + ' · GELU · × g' + '₀₁₂₃'[i],
    d + ' → ' + d, 'Layer ' + i + ' transforms ' + (i === 1 ? 'the normalised residue features' : 'the preceding layer’s output') +
    '. After GELU, each channel is multiplied by its own gate. Values below one attenuate the signal and values above one amplify it.', 'layer');
  target.classList.add('direct-graph');
  document.querySelector('#architecture-title').textContent = name + ' · Network architecture';
  target.innerHTML = `<svg viewBox="0 0 ${simple ? '900 920' : '840 640'}" role="group" aria-label="${name} decoder with ${simple || minimal ? 'one gate' : 'three gated layers'}">
    <defs>${['grey','blue'].map((name,i) => `<marker id="net-${name}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7Z" fill="${i ? '#4169e1' : '#747975'}"/></marker>`).join('')}</defs>
    ${simple ? simpleGraph(config, block, link) : minimal ? `
    <g class="net-label"><text x="280" y="17">FROZEN AF3 FEATURES</text><text x="700" y="17" fill="#3057c7">STOCHASTIC INPUT</text></g>
    ${link('M130 87V112')}${link('M420 87V112')}${link('M700 87V112',true)}
    ${link('M420 168V201')}${link('M700 168V201',true)}
    ${link('M582 230H551',true)}${link('M700 257V288',true)}${link('M420 257V288',true)}
    ${link('M130 168V317H319')}${link('M130 317V443')}
    <circle cx="130" cy="317" r="3" fill="#747975"/>
    ${link('M565 344V370',true)}${link('M565 425V447',true)}
    ${link('M449 476H244',true)}${link('M130 503V581')}
    ${link('M241 610H330')}${link('M561 610H617')}${link('M447 572V581')}
    ${block(130,61,222,'AF3 single','L × 384','Each of the L residues has 384 frozen AF3 features.')}
    ${block(420,61,256,'AF3 pair','L × L × 128','Each ordered residue pair has 128 frozen AF3 features.')}
    ${block(700,61,232,'Local noise','L × ' + l,'Each residue receives its own draw. There is no global noise vector.', 'noise')}
    ${block(130,141,222,'Single projection','384 → ' + d + ' · GELU','Normalisation, a linear projection and GELU produce the features used by both the gate network and the output path.')}
    ${block(420,141,256,'Pair projection','128 → 1 · tanh','A bias-free projection maps each normalised pair to one signed weight. Invalid pairs are masked and each row is L²-normalised.')}
    ${block(700,141,232,'Local OTD flow',steps + ' steps · L × ' + l,'A learned flow transforms the local noise for each ensemble member.', 'noise')}
    ${block(700,230,232,'Centre local codes','16 pilot draws','Subtracting the mean of 16 fixed pilot draws centres the codes before both branches.', 'noise')}
    ${block(420,230,256,'Signed regional mixing','1 head · L × ' + l,'Each residue receives a weighted sum of the centred local codes across all valid residues.', 'noise')}
    ${block(565,317,486,'Concatenate per residue',d + ' single + ' + l + ' local + ' + l + ' regional = ' + joined,'The network combines projected AF3 features with the local and regional codes.', 'noise')}
    ${block(565,399,232,'Gate network',joined + ' → ' + d + ' → ' + d,'Two linear projections with GELU between them produce one logit per channel.', 'noise')}
    ${block(565,476,232,'Gate · 2σ(logits)',d + ' per residue','The scaled sigmoid gives each channel a multiplier between zero and two.', 'noise')}
    ${block(130,476,222,'Apply gate','Single × gate · L × ' + d,'A single gate scales the projected residue features channel by channel. The result goes directly to the output projection.', 'layer')}
    ` : `
    <g class="net-label"><text x="211" y="17">FROZEN AF3 FEATURES</text><text x="628" y="17" fill="#3057c7">STOCHASTIC INPUTS</text></g>
    ${link('M110 87V112')}${link('M316 87V112')}${link('M524 87V112',true)}${link('M730 87V112',true)}
    ${link('M316 168V185H365V201')}${link('M524 168V185H475V201',true)}
    ${link('M110 168V317H319')}${link('M110 317V351H130V370')}
    <circle cx="110" cy="317" r="3" fill="#747975"/>
    ${link('M420 257V288',true)}${link('M617 141H634V288',true)}${link('M730 168V288',true)}
    ${link('M565 344V370',true)}
    ${link('M565 425V447',true)}
    <path d="M449 472H309V399 M309 472V545" class="net-link signal"/>
    ${[399,472,545].map(y => link('M309 ' + y + 'H244',true)).join('')}
    <g fill="#4169e1"><circle cx="309" cy="472" r="3"/><circle cx="309" cy="545" r="3"/></g>
    ${link('M130 426V443')}${link('M130 499V516')}${link('M130 572V581')}
    ${link('M241 610H330')}${link('M561 610H617')}${link('M447 572V581')}
    ${block(110,61,186,'AF3 single', 'L × ' + d, 'One frozen AF3 representation per residue. L denotes the number of residues. All shapes refer to a single protein.')}
    ${block(316,61,186,'AF3 pair','L × L × ' + p,'A feature vector for every ordered pair of valid residues. The model uses all pairs.')}
    ${block(524,61,186,'Local noise','L × ' + l,'Each residue receives its own random draw for every ensemble member.', 'noise')}
    ${block(730,61,186,'Global noise',g + ' channels','One draw is shared across the entire protein for each sample.', 'noise')}
    ${block(110,141,186,'Single projection',d + ' → ' + d,'Normalisation, a learned linear map and GELU produce the residue features. The normalised result feeds both the decoder and the mask network.')}
    ${block(316,141,186,'Pair projection',p + ' → 64 → ' + heads,'A dense projection and GELU feed a second linear map. A tanh nonlinearity produces signed pair weights for each regional head.')}
    ${block(524,141,186,'Local OTD flow',steps + ' steps · L × ' + l,'A learned flow transports residue-level noise. Its output feeds both regional mixing and the mask network.', 'noise')}
    ${block(730,141,186,'Global OTD flow',steps + ' steps · broadcast','The global flow transports a single code and repeats it at every residue. This lets distant residues share a source of variation.', 'noise')}
    ${block(420,230,256,'Signed regional mixing',heads + ' heads · L × ' + (heads*l),'Each head aggregates centred local codes using signed, L²-normalised AF3 pair weights. Positive and negative weights allow correlated and opposing responses.', 'noise')}
    ${block(565,317,486,'Concatenate per residue',d + ' single + ' + (heads*l) + ' regional + ' + l + ' local + ' + g + ' global = ' + joined,'Each row combines the residue representation with its regional, local and shared global codes.', 'noise')}
    ${block(565,399,232,'Mask network',joined + ' → ' + d + ' → ' + (3*d),'Two linear maps with GELU between them produce three sets of gate logits for each residue.', 'noise')}
    ${block(565,476,232,'Gates · 2σ(logits)','3 × ' + d + ' per residue','The sigmoid maps each logit to a gate between zero and two after scaling. The three groups independently modulate the three hidden layers.', 'noise')}
    ${layer(1,399)}${layer(2,472)}${layer(3,545)}
    `}
    ${block(simple ? 150 : 130,simple ? 880 : 610,simple ? 232 : 222,'Linear output',d + ' → 6','The final projection gives three translation and three rotation parameters per residue.')}
    ${block(simple ? 450 : 447,simple ? 780 : 545,228,'AF3 backbone','L × 4 × 3','The original AF3 positions of N, Cα, C and O supply the local frame and coordinates transformed by the decoder.')}
    ${block(simple ? 450 : 447,simple ? 880 : 610,228,'Rigid transform','Rotation + translation','Each residue moves as one rigid unit about its α-carbon. Its four backbone atoms retain their internal distances.')}
    ${block(simple ? 750 : 723,simple ? 880 : 610,simple ? 232 : 204,'Ensemble','K × L × 4 × 3','Repeating the forward pass with K noise draws produces K backbones. The viewer derives pLDDT and pAE from these samples.', 'output')}
  </svg>`;
  const detail = document.querySelector('#architecture-detail');
  function select(index) {
    target.querySelectorAll('[data-node]').forEach(node => node.setAttribute('aria-pressed', String(Number(node.dataset.node) === index)));
    detail.innerHTML = '<h4>' + escape(nodes[index].title) + '</h4><p>' + escape(nodes[index].info) + '</p>';
  }
  target.onclick = event => {
    const node = event.target.closest('[data-node]');
    if (node) select(Number(node.dataset.node));
  };
  target.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(Number(event.target.dataset.node));
    }
  };
  select(simple || minimal ? nodes.findIndex(node => node.title === 'Apply gate') : 10);
}

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function architecture(target, config) {
  target.classList.remove('direct-graph');
  target.onclick = target.onkeydown = null;
  if (['direct_af3_otd', 'minimal_otd', 'simple_otd'].includes(config.architecture)) return directArchitecture(target, config);
  const sparse = config.architecture === 'sparse_otd_transformer';
  const direct = sparse && config.af3_direct_features;
  const width = config.node_dim || 128, edge = config.edge_dim || 64, latent = config.otd_latent_dim || 16;
  const heads = config.attention_heads || 4, blocks = config.transformer_blocks || 4;
  const stages = sparse ? {
    inputs: ['AF3 conditioning', 'The deterministic AF3 backbone, residue representations, pair embeddings and amino-acid identities condition every sample. The protein is not refolded from scratch.'],
    nodes: ['Residue encoder', `Residue features are projected to ${width} channels, combined with amino-acid embeddings and processed by ${config.encoder_layers || 2} residual MLP layers.`],
    graph: ['Fixed multiscale graph', `${config.local_graph_neighbors || 24} local neighbours within ${config.spatial_cutoff || 15} Å and ${config.long_range_graph_neighbors || 8} long-range neighbours selected by farthest-point sampling. Sequence neighbours are included.`],
    edges: ['Pair and geometric features', `Pair representations, relative sequence positions and radial distance features are encoded into ${edge}-channel sparse edge features. These provide attention biases and condition the masks.`],
    base: ['Stochastic base code', 'Each ensemble member begins with an independent base draw. The same transported code is shared across the protein; its combination with AF3 features creates spatially structured gates.'],
    flow: ['Optimal Transport Dropout', `A learned flow transports a ${latent}-dimensional code with ${config.flow_steps || 4} integration steps. The code is broadcast to all sparse edges, where gates combine it with AF3-conditioned node and edge features.`],
    attention: ['OTD attention', `${heads} attention heads. A transported edge mask enters the attention logits through log(sigmoid(mask)) and gates the values through 2 × sigmoid(mask). Every residue retains its residual stream.`],
    ffn: ['Residual feed-forward network', `Layer normalisation, a ${width} → ${4 * width} → ${width} GELU feed-forward network and residual connections complete each of the ${blocks} transformer blocks.`],
    decoder: ['Rigid residue decoder', 'Six outputs per residue specify a translation and rotation in its AF3 N–Cα–C frame. The same rigid transform acts on N, Cα, C and O, preserving intra-residue geometry.'],
    ensemble: ['Structural ensemble', 'Different transported masks generate different backbone samples. pLDDT-like confidence, directional pAE and disagreement/error statistics are computed from these structures.'],
  } : {
    inputs: ['AF3 conditioning', 'AF3 residue and pair representations condition backbone corrections.'],
    nodes: ['Feature encoders', 'Residue and pair features are encoded and fused into the context recorded by this experiment.'],
    flow: ['Transported masks', 'A learned flow transforms stochastic latent codes into structured masks.'],
    decoder: ['Backbone decoder', 'The selected historical experiment decodes AF3-conditioned masked features into backbone corrections. The statistics below describe this selected run.'],
    ensemble: ['Structural ensemble', 'Confidence, alignment errors and consistency are derived from the sampled structures.'],
  };
  if (direct) {
    stages.inputs = ['AF3 conditioning', 'The deterministic AF3 backbone and frozen residue/pair representations condition every sample.'];
    stages.nodes = ['Direct AF3 residue features', `All ${width} AF3 channels pass directly into the transformer after normalisation. No input projection, amino-acid fusion or encoder MLP is used.`];
    stages.edges = ['Direct AF3 pair features', `All ${edge} pair channels are retained on the sparse graph. Relative sequence positions and radial distances enter separately as attention biases.`];
  }
  const block = (id, x, y, w, h, title, detail, cls = '') => `<g class="architecture-node ${cls}" role="button" tabindex="0" data-stage="${id}" aria-label="${escape(stages[id][0])}" aria-pressed="false"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/><text x="${x + 16}" y="${y + 27}" class="arch-label">${escape(title)}</text><text x="${x + 16}" y="${y + 48}" class="arch-subtitle">${escape(detail)}</text></g>`;
  const links = sparse ? `<path d="M214 83H250"/><path d="M214 385H250"/><path d="M120 118V175"/><path d="M214 220H250"/><path d="M440 83C475 83 470 235 520 235"/><path d="M440 220H480V255H520"/><path class="otd-connection" d="M440 385H475V280H520"/><path d="M730 302H770V211H800"/><path d="M890 256V345"/><path class="residual-connection" d="M500 180H480V400H750V325H730"/>`
    : '<path d="M214 83H250"/><path d="M440 83H510V211H800"/><path class="otd-connection" d="M440 385H750V235H800"/><path d="M890 256V345"/>';
  target.innerHTML = `<svg class="architecture-svg" viewBox="0 0 1000 465" role="group" aria-label="${sparse ? 'Sparse geometric transformer with OTD' : 'AF3-conditioned OTD model'}"><defs><marker id="arch-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7Z"/></marker></defs>${sparse ? '<rect class="transformer-outline" x="500" y="150" width="250" height="275" rx="18"/>' : ''}<g class="architecture-links">${links}</g>
    ${block('inputs',24,48,190,70,'AF3 inputs','Structure · single · pair')}
    ${block('nodes',250,48,190,70,direct?'Direct AF3 single':sparse?'Residue encoder':'Feature encoders',direct?`${width} channels · normalisation`:sparse?`${config.encoder_layers ?? 2} MLP layers · h ${width}`:'Residue + pair context')}
    ${sparse ? block('graph',24,175,190,90,'Multiscale graph',`${config.local_graph_neighbors || 24} local + ${config.long_range_graph_neighbors || 8} long-range`) + block('edges',250,175,190,90,direct?'Direct AF3 pair':'Edge encoder',direct?`${edge} channels · geometry biases`:`Pair + geometry · e ${edge}`) : ''}
    ${sparse ? block('base',24,345,190,80,'Base noise','One draw / protein / sample') : ''}
    ${block('flow',250,345,190,80,'OTD mask flow',`Latent ${sparse ? latent : config.latent_dim || '—'} · ${config.flow_steps || 4} steps`,'stochastic')}
    ${sparse ? `<text x="520" y="181" class="arch-group-label">Transformer × ${blocks}</text>${block('attention',520,208,210,82,'Multi-head attention',`${heads} heads · OTD logit + value gates`,'stochastic')}${block('ffn',520,320,210,80,'Residual FFN',`${width} → ${4 * width} → ${width}`)}<path class="architecture-inner-link" d="M625 290V320"/>` : ''}
    ${block('decoder',800,166,180,90,'Rigid decoder','6 values / residue')}
    ${block('ensemble',800,345,180,80,'N–Cα–C–O ensemble','S stochastic samples','output')}
    <g class="architecture-key"><path d="M25 449H51"/><text x="59" y="453">Conditioning / residual path</text><path class="otd-connection" d="M300 449H326"/><text x="334" y="453">Transported stochastic masks</text></g>
    </svg>`;
  const detail = document.querySelector('#architecture-detail');
  const select = (id) => {
    target.querySelectorAll('[data-stage]').forEach((node) => {
      const active = node.dataset.stage === id;
      node.classList.toggle('is-active', active); node.setAttribute('aria-pressed', String(active));
    });
    detail.innerHTML = `<h4>${escape(stages[id][0])}</h4><p>${escape(stages[id][1])}</p>`;
  };
  target.onclick = (event) => { const node = event.target.closest('[data-stage]'); if (node) select(node.dataset.stage); };
  target.onkeydown = (event) => { if (['Enter', ' '].includes(event.key)) { const node = event.target.closest('[data-stage]'); if (node) { event.preventDefault(); select(node.dataset.stage); } } };
  select(sparse ? 'attention' : 'decoder');
  document.querySelector('#architecture-title').textContent = sparse ? 'Sparse geometric transformer / OTD' : 'AF3-conditioned OTD architecture';
}
