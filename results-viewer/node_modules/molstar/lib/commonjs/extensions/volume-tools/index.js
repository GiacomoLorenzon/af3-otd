"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.removeDust = exports.flipVolumeX = exports.makeLabelAtPosition = exports.voxelBBox = exports.padGridBox = exports.softValue = exports.softMaskFromBinary = exports.selectByViews = exports.passesAllViews = exports.computeCandidates = exports.VolumeSegmentorBehavior = exports.VolumeMaskBehavior = void 0;
var mask_1 = require("./mask/index.js");
Object.defineProperty(exports, "VolumeMaskBehavior", { enumerable: true, get: function () { return mask_1.VolumeMaskBehavior; } });
var segmentor_1 = require("./segmentor/index.js");
Object.defineProperty(exports, "VolumeSegmentorBehavior", { enumerable: true, get: function () { return segmentor_1.VolumeSegmentorBehavior; } });
var candidates_1 = require("./candidates.js");
Object.defineProperty(exports, "computeCandidates", { enumerable: true, get: function () { return candidates_1.computeCandidates; } });
var view_selection_1 = require("./view-selection.js");
Object.defineProperty(exports, "passesAllViews", { enumerable: true, get: function () { return view_selection_1.passesAllViews; } });
Object.defineProperty(exports, "selectByViews", { enumerable: true, get: function () { return view_selection_1.selectByViews; } });
var soft_mask_1 = require("./soft-mask.js");
Object.defineProperty(exports, "softMaskFromBinary", { enumerable: true, get: function () { return soft_mask_1.softMaskFromBinary; } });
Object.defineProperty(exports, "softValue", { enumerable: true, get: function () { return soft_mask_1.softValue; } });
Object.defineProperty(exports, "padGridBox", { enumerable: true, get: function () { return soft_mask_1.padGridBox; } });
Object.defineProperty(exports, "voxelBBox", { enumerable: true, get: function () { return soft_mask_1.voxelBBox; } });
var voxel_labels_1 = require("./voxel-labels.js");
Object.defineProperty(exports, "makeLabelAtPosition", { enumerable: true, get: function () { return voxel_labels_1.makeLabelAtPosition; } });
var volume_ops_1 = require("./volume-ops.js");
Object.defineProperty(exports, "flipVolumeX", { enumerable: true, get: function () { return volume_ops_1.flipVolumeX; } });
Object.defineProperty(exports, "removeDust", { enumerable: true, get: function () { return volume_ops_1.removeDust; } });
