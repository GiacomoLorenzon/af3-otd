"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author David Sehnal <david.sehnal@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DataFormatProvider = DataFormatProvider;
exports.rawDataObject = rawDataObject;
exports.applyTransformerRaw = applyTransformerRaw;
exports.guessCifVariant = guessCifVariant;
const binary_cif_1 = require("../../mol-io/common/binary-cif.js");
const mol_task_1 = require("../../mol-task/index.js");
const objects_1 = require("../objects.js");
function DataFormatProvider(provider) { return provider; }
function rawDataObject(data) {
    return data instanceof Uint8Array
        ? new objects_1.PluginStateObject.Data.Binary(data)
        : new objects_1.PluginStateObject.Data.String(data);
}
/** Applies a transformer directly, without adding nodes to the state tree. */
function applyTransformerRaw(plugin, ctx, transformer, a, params) {
    const p = transformer.createDefaultParams(a, plugin);
    if (params) {
        for (const k of Object.keys(params)) {
            if (params[k] !== undefined)
                p[k] = params[k];
        }
    }
    // no built-in transformer uses the spine, which is only available during a state update
    const result = transformer.definition.apply({ a, params: p, cache: {}, spine: undefined }, plugin);
    return mol_task_1.Task.is(result) ? mol_task_1.Task.resolveInContext(result, ctx) : result;
}
function guessCifVariant(info, data) {
    if (info.ext === 'bcif') {
        try {
            const header = (0, binary_cif_1.getBinaryCifHeader)(data);
            if (header.encoder.startsWith('VolumeServer'))
                return 'dscif';
            // Assumes volseg-volume-server only serves segments
            if (header.encoder.startsWith('volseg-volume-server'))
                return 'segcif';
            if ((0, binary_cif_1.binaryCifHasCategory)(header, '_volume_data_3d_info')) {
                if ((0, binary_cif_1.binaryCifHasCategory)(header, '_volume_data_3d'))
                    return 'dscif';
                if ((0, binary_cif_1.binaryCifHasCategory)(header, '_segmentation_data_3d'))
                    return 'segcif';
            }
            if ((0, binary_cif_1.binaryCifHasCategory)(header, '_refln')) {
                if ((0, binary_cif_1.binaryCifHasColumn)(header, '_refln', 'pdbx_FWT') || (0, binary_cif_1.binaryCifHasColumn)(header, '_refln', 'pdbx_DELFWT')) {
                    return 'sfcif';
                }
            }
        }
        catch (e) {
            console.error(e);
        }
    }
    else if (info.ext === 'cif') {
        const str = data;
        if (str.startsWith('data_SERVER\n#\n_density_server_result'))
            return 'dscif';
        if (str.startsWith('data_SERVER\n#\ndata_SEGMENTATION_DATA'))
            return 'segcif';
        if (cifHasCategory(str, 'volume_data_3d_info')) {
            if (cifHasCategory(str, 'volume_data_3d'))
                return 'dscif';
            if (cifHasCategory(str, 'segmentation_data_3d'))
                return 'segcif';
        }
        // Structure factor CIF: has _refln category with map coefficients
        if (str.includes('_refln.pdbx_FWT') || str.includes('_refln.pdbx_DELFWT'))
            return 'sfcif';
        if (str.includes('atom_site_fract_x') || str.includes('atom_site.fract_x'))
            return 'coreCif';
    }
    return -1;
}
function cifHasCategory(file, categoryName) {
    return file.includes(`_${categoryName}.`);
}
