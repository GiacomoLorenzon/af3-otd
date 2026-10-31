/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Interactive volume tools for Mol*: `mask` carves a single soft-edged mask out of a volume,
 * `segmentor` splits one into several bodies. Both are driven by polygons drawn over the
 * viewport, so they share `ViewMask`, its projection and the in-place volume operations.
 *
 * For a full interactive UI, see `src/examples/volume-tools/`.
 */
export { VolumeMaskBehavior } from './mask/index.js';
export { VolumeSegmentorBehavior } from './segmentor/index.js';
export { computeCandidates } from './candidates.js';
export { passesAllViews, selectByViews } from './view-selection.js';
export { softMaskFromBinary, softValue, padGridBox, voxelBBox } from './soft-mask.js';
export { makeLabelAtPosition } from './voxel-labels.js';
export { flipVolumeX, removeDust } from './volume-ops.js';
export type { GridBox, Point2D, ViewMask } from './types.js';
