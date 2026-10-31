/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { CCP4Writer } from '../../../../mol-io/writer/ccp4/ccp4.js';
import { download } from '../../../../mol-util/download.js';
import { zip } from '../../../../mol-util/zip/zip.js';
import { computeBodyMask, scatterToFullBox } from './mask-compute.js';
/** Bodies with voxels, largest first (ties broken by id) — the order masks are exported in. */
export function orderBodiesBySize(bodies) {
    return bodies
        .filter(b => b.voxelCount > 0)
        .sort((a, b) => b.voxelCount - a.voxelCount || a.id - b.id);
}
/** File-name stem of a volume label (extension stripped), falling back to `volume`. */
export function maskBaseName(label) {
    const base = (label !== null && label !== void 0 ? label : '').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '').trim();
    return base || 'volume';
}
/** `{base}_body001_mask.mrc`, `rank` is 1-based. */
export function bodyMaskFileName(base, rank) {
    return `${base}_body${String(rank).padStart(3, '0')}_mask.mrc`;
}
/** Effective mask params of one body: per-body overrides on top of the defaults. */
export function resolveBodyMaskParams(body, defaults) {
    var _a, _b;
    return {
        extend: (_a = body.extend) !== null && _a !== void 0 ? _a : defaults.extend,
        softEdge: (_b = body.softEdge) !== null && _b !== void 0 ? _b : defaults.softEdge,
        pruneBelowThreshold: defaults.pruneBelowThreshold,
    };
}
/** MRC bytes of a body mask on the full source grid (same box and origin as the source). */
export function writeBodyMaskMrc(volume, result) {
    const full = new Float32Array(volume.grid.cells.data.length);
    scatterToFullBox(result, volume.grid.cells.space, full);
    return CCP4Writer.writeMrc(volume.grid, full);
}
/** Downloads the volume's current voxel data as a float32 MRC, in-place edits included. */
export function downloadVolumeMrc(volume, baseName) {
    const raw = volume.grid.cells.data;
    const data = raw instanceof Float32Array ? raw : Float32Array.from(raw);
    const buffer = CCP4Writer.writeMrc(volume.grid, data);
    download(new Blob([buffer], { type: 'application/octet-stream' }), `${baseName}_volume.mrc`);
}
/**
 * Computes and downloads one MRC mask per body, largest body first. Returns the file names
 * in export order.
 */
export async function exportBodyMasks(volume, store, defaults, thresholdAbs, options, ctx) {
    const ordered = orderBodiesBySize(store.bodies);
    const files = {};
    const names = [];
    for (let i = 0; i < ordered.length; i++) {
        const body = ordered[i];
        await ctx.update({ message: `Computing mask for ${body.name}…`, current: i, max: ordered.length });
        const result = await computeBodyMask(volume, store.labels, body.id, resolveBodyMaskParams(body, defaults), thresholdAbs, ctx);
        if (!result || result.voxelCount === 0)
            continue;
        const name = bodyMaskFileName(options.baseName, names.length + 1);
        names.push(name);
        const buffer = writeBodyMaskMrc(volume, result);
        if (options.bundleZip) {
            files[name] = new Uint8Array(buffer);
        }
        else {
            download(new Blob([buffer], { type: 'application/octet-stream' }), name);
        }
    }
    if (options.bundleZip && names.length > 0) {
        await ctx.update({ message: 'Bundling masks…' });
        const zipped = await zip(ctx, files, !options.compress);
        download(new Blob([zipped], { type: 'application/zip' }), `${options.baseName}_body_masks.zip`);
    }
    return names;
}
