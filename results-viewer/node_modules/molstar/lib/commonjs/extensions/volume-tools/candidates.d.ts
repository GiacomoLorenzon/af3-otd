/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { Volume } from '../../mol-model/volume.js';
/**
 * Data offsets (memory order) of all voxels with density >= `thresholdAbs`.
 * Labelling operations iterate these instead of the whole grid.
 */
export declare function computeCandidates(volume: Volume, thresholdAbs: number): Int32Array;
