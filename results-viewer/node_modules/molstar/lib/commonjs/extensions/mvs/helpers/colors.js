"use strict";
/**
 * Copyright (c) 2025 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MvsNamedColorLists = exports.MvsNamedColorDicts = void 0;
const constants_1 = require("../../../mol-model/structure/structure/carbohydrates/constants.js");
const element_symbol_1 = require("../../../mol-theme/color/element-symbol.js");
const residue_name_1 = require("../../../mol-theme/color/residue-name.js");
const secondary_structure_1 = require("../../../mol-theme/color/secondary-structure.js");
const color_1 = require("../../../mol-util/color/index.js");
const lists_1 = require("../../../mol-util/color/lists.js");
const object_1 = require("../../../mol-util/object.js");
/** Colors for individual elements, except carbon */
const ElementSymbolColorDict = MvsColorDict((0, object_1.omitObjectKeys)(element_symbol_1.ElementSymbolColors, ['C'])); // ommitting carbon color to allow easier combination of multiple color layers
/** Colors for individual amino acids, based on Jmol */
const ResidueNameColorDict = MvsColorDict(residue_name_1.ResidueNameColors);
/** Colors for amino acid groups, based on Clustal (https://www.jalview.org/help/html/colourSchemes/clustal.html) */
const AminoGroupColors = {
    aromatic: '#15A4A4',
    hydrophobic: '#80A0F0',
    polar: '#15C015',
    positive: '#F01505',
    negative: '#C048C0',
    proline: '#C0C000',
    cysteine: '#F08080',
    glycine: '#F09048',
};
/** Colors for individual amino acids, based on Clustal (https://www.jalview.org/help/html/colourSchemes/clustal.html), plus Jmol colors for nucleotides (http://jmol.sourceforge.net/jscolors/) */
const ResiduePropertyColorDict = {
    ...ResidueNameColorDict, // to keep nucleotide coloring
    HIS: AminoGroupColors.aromatic,
    TYR: AminoGroupColors.aromatic,
    ALA: AminoGroupColors.hydrophobic,
    VAL: AminoGroupColors.hydrophobic,
    LEU: AminoGroupColors.hydrophobic,
    ILE: AminoGroupColors.hydrophobic,
    MET: AminoGroupColors.hydrophobic,
    PHE: AminoGroupColors.hydrophobic,
    TRP: AminoGroupColors.hydrophobic,
    SER: AminoGroupColors.polar,
    THR: AminoGroupColors.polar,
    ASN: AminoGroupColors.polar,
    GLN: AminoGroupColors.polar,
    LYS: AminoGroupColors.positive,
    ARG: AminoGroupColors.positive,
    ASP: AminoGroupColors.negative,
    GLU: AminoGroupColors.negative,
    PRO: AminoGroupColors.proline,
    CYS: AminoGroupColors.cysteine,
    GLY: AminoGroupColors.glycine,
};
/** Colors for secondary structure types, based on Jmol colors (http://jmol.sourceforge.net/jscolors/) */
const SecondaryStructureColors = MvsColorDict({
    // Simple categories
    helix: secondary_structure_1.SecondaryStructureColors.alphaHelix,
    strand: secondary_structure_1.SecondaryStructureColors.betaStrand,
    turn: secondary_structure_1.SecondaryStructureColors.betaTurn,
    bend: secondary_structure_1.SecondaryStructureColors.bend,
    // DSSP categories
    H: secondary_structure_1.SecondaryStructureColors.alphaHelix,
    B: secondary_structure_1.SecondaryStructureColors.betaStrand,
    E: secondary_structure_1.SecondaryStructureColors.betaStrand,
    G: secondary_structure_1.SecondaryStructureColors.threeTenHelix,
    I: secondary_structure_1.SecondaryStructureColors.piHelix,
    P: (0, color_1.Color)(0xA00000), // Polyproline II helix, Jmol has no color for it
    T: secondary_structure_1.SecondaryStructureColors.betaTurn,
    S: secondary_structure_1.SecondaryStructureColors.bend,
});
function makeCarbohydrateSymbolColors() {
    const secondaryColor = color_1.Color.toHexStyle(constants_1.SaccharideColors.Secondary);
    const out = {};
    for (const [compId, comp] of constants_1.SaccharideCompIdMap) {
        const primaryColor = color_1.Color.toHexStyle(comp.color);
        const hasSecondary = (0, constants_1.isSaccharideShapeDivided)(comp.type);
        out[compId] = (hasSecondary ? `${primaryColor}/${secondaryColor}` : primaryColor);
    }
    return out;
}
exports.MvsNamedColorDicts = {
    ElementSymbol: ElementSymbolColorDict,
    ResidueName: ResidueNameColorDict,
    ResidueProperties: ResiduePropertyColorDict,
    SecondaryStructure: SecondaryStructureColors,
    CarbohydrateSymbol: makeCarbohydrateSymbolColors(),
};
exports.MvsNamedColorLists = {
    // Sequential single-hue
    Reds: MvsColorList(lists_1.ColorLists['reds']),
    Oranges: MvsColorList(lists_1.ColorLists['oranges']),
    Greens: MvsColorList(lists_1.ColorLists['greens']),
    Blues: MvsColorList(lists_1.ColorLists['blues']),
    Purples: MvsColorList(lists_1.ColorLists['purples']),
    Greys: MvsColorList(lists_1.ColorLists['greys']),
    // Sequential multi-hue
    OrRd: MvsColorList(lists_1.ColorLists['orange-red']),
    BuGn: MvsColorList(lists_1.ColorLists['blue-green']),
    PuBuGn: MvsColorList(lists_1.ColorLists['purple-blue-green']),
    GnBu: MvsColorList(lists_1.ColorLists['green-blue']),
    PuBu: MvsColorList(lists_1.ColorLists['purple-blue']),
    BuPu: MvsColorList(lists_1.ColorLists['blue-purple']),
    RdPu: MvsColorList(lists_1.ColorLists['red-purple']),
    PuRd: MvsColorList(lists_1.ColorLists['purple-red']),
    YlOrRd: MvsColorList(lists_1.ColorLists['yellow-orange-red']),
    YlOrBr: MvsColorList(lists_1.ColorLists['yellow-orange-brown']),
    YlGn: MvsColorList(lists_1.ColorLists['yellow-green']),
    YlGnBu: MvsColorList(lists_1.ColorLists['yellow-green-blue']),
    Magma: MvsColorList(lists_1.ColorLists['magma']),
    Inferno: MvsColorList(lists_1.ColorLists['inferno']),
    Plasma: MvsColorList(lists_1.ColorLists['plasma']),
    Viridis: MvsColorList(lists_1.ColorLists['viridis']),
    Cividis: MvsColorList(lists_1.ColorLists['cividis']),
    Turbo: MvsColorList(lists_1.ColorLists['turbo']),
    Warm: MvsColorList(lists_1.ColorLists['warm']),
    Cool: MvsColorList(lists_1.ColorLists['cool']),
    CubehelixDefault: MvsColorList(lists_1.ColorLists['cubehelix-default']),
    // Cyclical
    Rainbow: MvsColorList(lists_1.ColorLists['rainbow']),
    Sinebow: MvsColorList(lists_1.ColorLists['sinebow']),
    // Diverging
    RdBu: MvsColorList(lists_1.ColorLists['red-blue']),
    RdGy: MvsColorList(lists_1.ColorLists['red-grey']),
    PiYG: MvsColorList(lists_1.ColorLists['pink-yellow-green']),
    BrBG: MvsColorList(lists_1.ColorLists['brown-white-green']),
    PRGn: MvsColorList(lists_1.ColorLists['purple-green']),
    PuOr: MvsColorList(lists_1.ColorLists['purple-orange']),
    RdYlGn: MvsColorList(lists_1.ColorLists['red-yellow-green']),
    RdYlBu: MvsColorList(lists_1.ColorLists['red-yellow-blue']),
    Spectral: MvsColorList(lists_1.ColorLists['spectral']),
    // Categorical
    Category10: MvsColorList(lists_1.ColorLists['category-10']),
    Observable10: MvsColorList(lists_1.ColorLists['observable-10']),
    Tableau10: MvsColorList(lists_1.ColorLists['tableau-10']),
    Set1: MvsColorList(lists_1.ColorLists['set-1']),
    Set2: MvsColorList(lists_1.ColorLists['set-2']),
    Set3: MvsColorList(lists_1.ColorLists['set-3']),
    Pastel1: MvsColorList(lists_1.ColorLists['pastel-1']),
    Pastel2: MvsColorList(lists_1.ColorLists['pastel-2']),
    Dark2: MvsColorList(lists_1.ColorLists['dark-2']),
    Paired: MvsColorList(lists_1.ColorLists['paired']),
    Accent: MvsColorList(lists_1.ColorLists['accent']),
    // Additional lists, not standard for visualization in general, but commonly used for structures
    Chainbow: MvsColorList(lists_1.ColorLists['turbo-no-black']),
};
function MvsColorList(colors) {
    return colors.list.map(entry => color_1.Color.toHexStyle(color_1.Color.fromColorListEntry(entry)));
}
function MvsColorDict(colors) {
    return (0, object_1.mapObjectMap)(colors, color => color_1.Color.toHexStyle(color));
}
