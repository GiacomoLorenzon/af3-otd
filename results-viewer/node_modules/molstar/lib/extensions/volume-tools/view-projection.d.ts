/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Projecting voxels into the camera a `ViewMask` was drawn in — shared by the volume tools.
 */
import { Viewport } from '../../mol-canvas3d/camera/util.js';
import { Mat4, Vec3 } from '../../mol-math/linear-algebra.js';
import type { ViewMask } from './types.js';
/** Pre-computed camera data for a single ViewMask — built once before the voxel loop. */
export interface PreparedMask {
    projectionView: Mat4;
    viewport: Viewport;
    normPolygon: [number, number][];
    inverted: boolean;
}
export declare function prepareMask(mask: ViewMask): PreparedMask;
/** Projects a world-space point to normalised [0,1] canvas coords (Y flipped), written to `out`. */
export declare function projectToNormInPlace(worldPos: Vec3, prepared: PreparedMask, out: [number, number]): void;
