"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeVolumeMask = computeVolumeMask;
exports.computeStructureMask = computeStructureMask;
exports.buildMaskVolume = buildMaskVolume;
const volume_1 = require("../../../../mol-model/volume.js");
const linear_algebra_1 = require("../../../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../../../mol-model/custom-property.js");
const candidates_1 = require("../../candidates.js");
const view_projection_1 = require("../../view-projection.js");
const view_selection_1 = require("../../view-selection.js");
const tmpVec3 = (0, linear_algebra_1.Vec3)();
const tmpG2C = (0, linear_algebra_1.Mat4)();
const tmpNorm = [0, 0];
async function computeVolumeMask(volume, params, ctx) {
    const { viewMasks, threshold, skipThreshold, invertPolygons } = params;
    const { cells: { space }, stats } = volume.grid;
    const [nx, ny, nz] = space.dimensions;
    const selected = new Uint8Array(nx * ny * nz);
    if (skipThreshold) {
        // No density gate, so every voxel is a candidate and the grid has to be walked.
        linear_algebra_1.Mat4.copy(tmpG2C, volume_1.Grid.getGridToCartesianTransform(volume.grid));
        const prepared = viewMasks.map(view_projection_1.prepareMask);
        const step = Math.max(1, Math.floor(nx / 20));
        for (let i = 0; i < nx; i++) {
            if (i % step === 0)
                await ctx.update({ message: 'Selecting voxels…', current: i, max: nx });
            for (let j = 0; j < ny; j++) {
                for (let k = 0; k < nz; k++) {
                    linear_algebra_1.Vec3.set(tmpVec3, i, j, k);
                    linear_algebra_1.Vec3.transformMat4(tmpVec3, tmpVec3, tmpG2C);
                    const passes = (0, view_selection_1.passesAllViews)(tmpVec3, prepared, tmpNorm);
                    if (invertPolygons ? !passes : passes)
                        selected[space.dataOffset(i, j, k)] = 1;
                }
            }
        }
    }
    else {
        const absThreshold = volume_1.Volume.IsoValue.toAbsolute(threshold, stats).absoluteValue;
        await ctx.update({ message: 'Collecting voxels above the threshold…' });
        const candidates = (0, candidates_1.computeCandidates)(volume, absThreshold);
        await (0, view_selection_1.selectByViews)(volume, candidates, viewMasks, selected, ctx, !!invertPolygons);
    }
    return selected;
}
/**
 * Mark all voxels within `radiusAngstrom` Å of any atom in `atomPositions`.
 * `atomPositions` is a flat Float32Array of world-space XYZ triplets.
 */
function computeStructureMask(volume, atomPositions, radiusAngstrom) {
    const { cells: { space } } = volume.grid;
    const [nx, ny, nz] = space.dimensions;
    const selected = new Uint8Array(nx * ny * nz);
    const g2c = volume_1.Grid.getGridToCartesianTransform(volume.grid);
    const c2g = linear_algebra_1.Mat4.invert((0, linear_algebra_1.Mat4)(), g2c);
    // Estimate voxel size as average column magnitude of g2c
    const vx = Math.sqrt(g2c[0] ** 2 + g2c[1] ** 2 + g2c[2] ** 2);
    const vy = Math.sqrt(g2c[4] ** 2 + g2c[5] ** 2 + g2c[6] ** 2);
    const vz = Math.sqrt(g2c[8] ** 2 + g2c[9] ** 2 + g2c[10] ** 2);
    const avgVoxelSize = (vx + vy + vz) / 3;
    const r = Math.ceil(radiusAngstrom / avgVoxelSize);
    const r2 = r * r;
    const gp = (0, linear_algebra_1.Vec3)();
    const atomCount = (atomPositions.length / 3) | 0;
    for (let a = 0; a < atomCount; a++) {
        linear_algebra_1.Vec3.set(gp, atomPositions[a * 3], atomPositions[a * 3 + 1], atomPositions[a * 3 + 2]);
        linear_algebra_1.Vec3.transformMat4(gp, gp, c2g);
        const ci = Math.round(gp[0]), cj = Math.round(gp[1]), ck = Math.round(gp[2]);
        for (let di = -r; di <= r; di++) {
            const ni = ci + di;
            if (ni < 0 || ni >= nx)
                continue;
            for (let dj = -r; dj <= r; dj++) {
                const nj = cj + dj;
                if (nj < 0 || nj >= ny)
                    continue;
                for (let dk = -r; dk <= r; dk++) {
                    if (di * di + dj * dj + dk * dk > r2)
                        continue;
                    const nk = ck + dk;
                    if (nk < 0 || nk >= nz)
                        continue;
                    selected[space.dataOffset(ni, nj, nk)] = 1;
                }
            }
        }
    }
    return selected;
}
function computeSigma(data, mean) {
    let sumSq = 0;
    for (let i = 0; i < data.length; i++)
        sumSq += (data[i] - mean) ** 2;
    return Math.sqrt(sumSq / data.length);
}
function buildMaskVolume(source, data) {
    const srcGrid = source.grid;
    const [nx, ny, nz] = srcGrid.cells.space.dimensions;
    const axisOrder = srcGrid.cells.space.axisOrderSlowToFast.slice();
    const space = linear_algebra_1.Tensor.Space([nx, ny, nz], axisOrder, Float32Array);
    const floatData = data instanceof Float32Array ? data : new Float32Array(data);
    let sum = 0;
    for (let i = 0; i < floatData.length; i++)
        sum += floatData[i];
    const mean = sum / floatData.length;
    return {
        label: 'Mask',
        entryId: source.entryId,
        grid: {
            transform: srcGrid.transform,
            cells: linear_algebra_1.Tensor.create(space, linear_algebra_1.Tensor.Data1(floatData)),
            stats: { min: 0, max: 1, mean, sigma: computeSigma(floatData, mean) },
        },
        instances: source.instances,
        sourceData: { kind: 'custom', name: 'Volume Mask', data: null },
        customProperties: new custom_property_1.CustomProperties(),
        _propertyData: {},
        _localPropertyData: {},
    };
}
