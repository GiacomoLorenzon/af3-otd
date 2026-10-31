"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Reading a per-voxel label array from isosurface vertex positions — shared by the color
 * themes of the volume tools.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeLabelAtPosition = makeLabelAtPosition;
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const volume_1 = require("../../mol-model/volume.js");
function clampCell(v, n) {
    return Math.min(Math.max(v, 0), Math.max(n - 2, 0));
}
/**
 * Maps a world position to the label of the densest corner of the grid cell containing it.
 * Isosurface vertices lie on cell edges between an inside and an outside voxel, so taking the
 * densest corner always picks the inside voxel and surfaces are colored without speckle.
 */
function makeLabelAtPosition(volume, labels) {
    const { space, data } = volume.grid.cells;
    const values = data;
    const [nx, ny, nz] = space.dimensions;
    const c2g = linear_algebra_1.Mat4.invert((0, linear_algebra_1.Mat4)(), volume_1.Grid.getGridToCartesianTransform(volume.grid));
    const g = (0, linear_algebra_1.Vec3)();
    return (position) => {
        linear_algebra_1.Vec3.transformMat4(g, position, c2g);
        const i0 = clampCell(Math.floor(g[0]), nx), i1 = Math.min(i0 + 1, nx - 1);
        const j0 = clampCell(Math.floor(g[1]), ny), j1 = Math.min(j0 + 1, ny - 1);
        const k0 = clampCell(Math.floor(g[2]), nz), k1 = Math.min(k0 + 1, nz - 1);
        let best = -Infinity, label = 0;
        for (let i = i0; i <= i1; i++) {
            for (let j = j0; j <= j1; j++) {
                for (let k = k0; k <= k1; k++) {
                    const o = space.dataOffset(i, j, k);
                    const v = values[o];
                    if (v > best) {
                        best = v;
                        label = labels[o];
                    }
                }
            }
        }
        return label;
    };
}
