import { StructureFocusRepresentation } from 'molstar/lib/mol-plugin/behavior/dynamic/selection/structure-focus-representation.js';
import renderMathInElement from 'katex/contrib/auto-render';
import 'katex/dist/katex.min.css';
import { OrderedSet } from 'molstar/lib/mol-data/int.js';
import { Bond, StructureElement, Unit } from 'molstar/lib/mol-model/structure.js';
import residues from './ubiquitin.json';
import structureData from './ubiquitin.cif?raw';

const diagrams = import.meta.glob('./amino/*.svg', { eager: true, import: 'default' });
// Page order in scripts/amino.tex.
const names = {
  ALA: 'Alanine', ARG: 'Arginine', ASN: 'Asparagine', ASP: 'Aspartic acid',
  GLN: 'Glutamine', GLU: 'Glutamic acid', GLY: 'Glycine', HIS: 'Histidine',
  ILE: 'Isoleucine', LEU: 'Leucine', LYS: 'Lysine', MET: 'Methionine',
  PHE: 'Phenylalanine', PRO: 'Proline', SER: 'Serine', THR: 'Threonine',
  TYR: 'Tyrosine', VAL: 'Valine',
};

function residueLoci(structure, index) {
  const elements = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const positions = [];
    const segments = unit.model.atomicHierarchy.residueAtomSegments.index;
    unit.elements.forEach((element, i) => {
      if (segments[element] === index) positions.push(i);
    });
    if (positions.length) elements.push({ unit, indices: OrderedSet.ofSortedArray(Int32Array.from(positions)) });
  }
  return StructureElement.Loci(structure, elements);
}

export async function initHome({ createViewer, applyResidueTheme, uniformThemeProvider }) {
  const $ = selector => document.querySelector(selector);
  renderMathInElement($('.definitions'), {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false },
    ],
  });
  const sequence = $('#sequence');
  const status = $('#fold-status');
  const reset = $('#fold-reset');
  const focus = $('#fold-focus');
  reset.disabled = focus.disabled = true;
  let viewer, structure, selected = 43;
  function select(index) {
    if (!residues[index]) return;
    selected = index;
    const { name, code, plddt } = residues[index];
    const page = String(Object.keys(names).indexOf(name) + 1).padStart(2, '0');
    $('#residue-label').textContent = 'Residue ' + (index + 1) + ' of ' + residues.length;
    $('#amino-name').textContent = names[name];
    $('#amino-code').textContent = name + ' · ' + code;
    $('#amino-score').textContent = plddt.toFixed(2);
    $('#amino-formula').src = diagrams['./amino/' + page + '.svg'];
    $('#amino-formula').alt = 'Structural formula of ' + names[name].toLowerCase();
    [...sequence.children].forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    if (structure) {
      const loci = residueLoci(structure, selected);
      viewer.plugin.managers.structure.focus.setFromLoci(loci);
    }
  }
  residues.forEach(({ name, code }, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = code;
    button.title = names[name] + ' ' + (i + 1);
    button.setAttribute('aria-label', button.title);
    button.onclick = () => select(i);
    sequence.append(button);
  });
  sequence.onkeydown = event => {
    const cols = getComputedStyle(sequence).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -cols, ArrowDown: cols }[event.key];
    if (!step) return;
    event.preventDefault();
    select(Math.max(0, Math.min(residues.length - 1, selected + step)));
    sequence.children[selected].focus();
  };
  select(selected);
  try {
    viewer = await createViewer('fold');
    await viewer.loadStructureFromData(structureData, 'mmcif', { dataLabel: 'Ubiquitin' });
    const royalBlue = uniformThemeProvider('home-royal-blue', 'Royal Blue', 0x4169e1);
    await applyResidueTheme(viewer, royalBlue);
    await viewer.plugin.state.updateBehavior(StructureFocusRepresentation, params => {
      params.components = ['target'];
      params.targetParams.colorTheme = { name: royalBlue.name, params: {} };
    });
    structure = viewer.plugin.managers.structure.hierarchy.current.structures[0].cell.obj.data;
    viewer.plugin.behaviors.interaction.click.subscribe(({ current, button }) => {
      if (button !== 1) return;
      const loci = Bond.isLoci(current.loci) ? Bond.toStructureElementLoci(current.loci) : current.loci;
      if (!StructureElement.Loci.is(loci) || !loci.elements.length) return;
      const { unit, indices } = loci.elements[0];
      if (!Unit.isAtomic(unit)) return;
      const element = unit.elements[OrderedSet.getAt(indices, 0)];
      select(unit.model.atomicHierarchy.residueAtomSegments.index[element]);
    });
    reset.onclick = () => viewer.plugin.managers.camera.reset(undefined, 250);
    focus.onclick = () => viewer.plugin.managers.camera.focusLoci(residueLoci(structure, selected),
      { durationMs: 250, minRadius: 7, extraRadius: 3 });
    reset.disabled = focus.disabled = false;
    select(selected);
    status.hidden = true;
    return viewer;
  } catch (error) {
    console.error(error);
    status.textContent = '3D view unavailable. Select a residue in the sequence to see its formula.';
  }
}
