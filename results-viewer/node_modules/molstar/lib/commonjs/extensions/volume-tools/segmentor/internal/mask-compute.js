"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeBodyMask = computeBodyMask;
exports.buildCroppedMaskVolume = buildCroppedMaskVolume;
exports.scatterToFullBox = scatterToFullBox;
const volume_1 = require("../../../../mol-model/volume.js");
const linear_algebra_1 = require("../../../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../../../mol-model/custom-property.js");
const soft_mask_1 = require("../../soft-mask.js");
const distance_transform_1 = require("../../../../mol-math/geometry/distance-transform.js");
/**
 * Soft mask of one body: binary body voxels (optionally restricted to density >= threshold),
 * dilated by `extend` voxels and given a cosine soft edge, computed only inside the padded
 * bounding box of the body. Returns undefined when the body has no voxels.
 */
async function computeBodyMask(volume, labels, bodyId, params, thresholdAbs, ctx) {
    const { space, data } = volume.grid.cells;
    const values = data;
    const tight = (0, soft_mask_1.voxelBBox)(labels, space, bodyId);
    if (!tight)
        return undefined;
    const pad = params.extend + params.softEdge + 1;
    const box = (0, soft_mask_1.padGridBox)(tight, pad, space.dimensions);
    const [bx, by, bz] = box.dims;
    const [x0, y0, z0] = box.min;
    const n = bx * by * bz;
    await ctx.update({ message: 'Collecting body voxels…' });
    const inside = new Uint8Array(n);
    let voxelCount = 0;
    for (let z = 0; z < bz; z++) {
        for (let y = 0; y < by; y++) {
            const row = y * bx + z * bx * by;
            for (let x = 0; x < bx; x++) {
                const o = space.dataOffset(x0 + x, y0 + y, z0 + z);
                if (labels[o] !== bodyId)
                    continue;
                if (params.pruneBelowThreshold && values[o] < thresholdAbs)
                    continue;
                inside[row + x] = 1;
                voxelCount++;
            }
        }
    }
    const out = new Float32Array(n);
    if (voxelCount === 0)
        return { box, data: out, voxelCount };
    if (params.extend <= 0 && params.softEdge <= 0) {
        for (let i = 0; i < n; i++)
            out[i] = inside[i];
        return { box, data: out, voxelCount };
    }
    await ctx.update({ message: 'Computing distance transform…' });
    const distSq = (0, distance_transform_1.squaredDistanceTransform3D)(inside, bx, by, bz, out);
    await ctx.update({ message: 'Applying soft edge…' });
    for (let i = 0; i < n; i++) {
        out[i] = (0, soft_mask_1.softValue)(Math.sqrt(distSq[i]), params.extend, params.softEdge);
    }
    return { box, data: out, voxelCount };
}
function computeStats(data) {
    let min = Infinity, max = -Infinity, sum = 0;
    for (let i = 0; i < data.length; i++) {
        const v = data[i];
        if (v < min)
            min = v;
        if (v > max)
            max = v;
        sum += v;
    }
    const mean = data.length ? sum / data.length : 0;
    let sumSq = 0;
    for (let i = 0; i < data.length; i++)
        sumSq += (data[i] - mean) ** 2;
    return { min, max, mean, sigma: data.length ? Math.sqrt(sumSq / data.length) : 0 };
}
/**
 * Wraps a body mask result into a `Volume` covering only its bounding box. The grid transform
 * is the source transform composed with the box offset, so the cropped volume renders in place.
 */
function buildCroppedMaskVolume(source, result, label) {
    const g2c = volume_1.Grid.getGridToCartesianTransform(source.grid);
    const offset = linear_algebra_1.Mat4.fromTranslation((0, linear_algebra_1.Mat4)(), result.box.min);
    const matrix = linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), g2c, offset);
    const [bx, by, bz] = result.box.dims;
    const space = linear_algebra_1.Tensor.Space([bx, by, bz], [2, 1, 0], Float32Array);
    return {
        label,
        entryId: source.entryId,
        grid: {
            transform: { kind: 'matrix', matrix },
            cells: linear_algebra_1.Tensor.create(space, linear_algebra_1.Tensor.Data1(result.data)),
            stats: computeStats(result.data),
        },
        instances: source.instances,
        sourceData: { kind: 'custom', name: 'Volume Body Mask', data: null },
        customProperties: new custom_property_1.CustomProperties(),
        _propertyData: Object.create(null),
        _localPropertyData: Object.create(null),
    };
}
/** Writes a bounding-box mask result into a full-size array laid out like the source grid. */
function scatterToFullBox(result, space, out) {
    const [bx, by, bz] = result.box.dims;
    const [x0, y0, z0] = result.box.min;
    for (let z = 0; z < bz; z++) {
        for (let y = 0; y < by; y++) {
            const row = y * bx + z * bx * by;
            for (let x = 0; x < bx; x++) {
                out[space.dataOffset(x0 + x, y0 + y, z0 + z)] = result.data[row + x];
            }
        }
    }
    return out;
}
