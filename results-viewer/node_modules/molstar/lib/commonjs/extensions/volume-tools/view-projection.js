"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Projecting voxels into the camera a `ViewMask` was drawn in — shared by the volume tools.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareMask = prepareMask;
exports.projectToNormInPlace = projectToNormInPlace;
const camera_1 = require("../../mol-canvas3d/camera.js");
const util_1 = require("../../mol-canvas3d/camera/util.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const tmpVec4 = (0, linear_algebra_1.Vec4)();
function prepareMask(mask) {
    const viewport = util_1.Viewport.create(0, 0, mask.viewportWidth, mask.viewportHeight);
    const cam = new camera_1.Camera(mask.cameraSnapshot, viewport);
    cam.update();
    // Deep-copy the matrix (Camera keeps it as a mutable property)
    const projectionView = linear_algebra_1.Mat4.copy((0, linear_algebra_1.Mat4)(), cam.projectionView);
    const w = mask.canvasWidth, h = mask.canvasHeight;
    const normPolygon = mask.polygon.map(([px, py]) => [px / w, py / h]);
    return { projectionView, viewport, normPolygon, inverted: !!mask.inverted };
}
/** Projects a world-space point to normalised [0,1] canvas coords (Y flipped), written to `out`. */
function projectToNormInPlace(worldPos, prepared, out) {
    (0, util_1.cameraProject)(tmpVec4, worldPos, prepared.viewport, prepared.projectionView);
    out[0] = tmpVec4[0] / prepared.viewport.width;
    out[1] = 1 - tmpVec4[1] / prepared.viewport.height;
}
