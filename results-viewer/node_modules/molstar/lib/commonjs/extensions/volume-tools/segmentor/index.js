"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Volume Segmentor extension for Mol*: interactively split a volume into several bodies and
 * export one soft-edged MRC mask per body.
 *
 * For a full interactive UI, see `src/examples/volume-tools/`.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.writeBodyMaskMrc = exports.orderBodiesBySize = exports.maskBaseName = exports.downloadVolumeMrc = exports.bodyMaskFileName = exports.exportBodyMasks = exports.recomputeStats = exports.removeDustInPlace = exports.flipHandednessInPlace = exports.computeCandidates = exports.scatterToFullBox = exports.buildCroppedMaskVolume = exports.computeBodyMask = exports.BodyLabels = exports.BodyLabelColorThemeParams = exports.BodyLabelColorThemeProvider = exports.BodyMaskFromLabelsTag = exports.BodyMaskFromLabels = exports.isBodyMaskCell = exports.VolumeSegmentorManager = exports.VolumeSegmentorBehavior = void 0;
var behavior_1 = require("./behavior.js");
Object.defineProperty(exports, "VolumeSegmentorBehavior", { enumerable: true, get: function () { return behavior_1.VolumeSegmentorBehavior; } });
var manager_1 = require("./manager.js");
Object.defineProperty(exports, "VolumeSegmentorManager", { enumerable: true, get: function () { return manager_1.VolumeSegmentorManager; } });
Object.defineProperty(exports, "isBodyMaskCell", { enumerable: true, get: function () { return manager_1.isBodyMaskCell; } });
var transformers_1 = require("./transformers.js");
Object.defineProperty(exports, "BodyMaskFromLabels", { enumerable: true, get: function () { return transformers_1.BodyMaskFromLabels; } });
Object.defineProperty(exports, "BodyMaskFromLabelsTag", { enumerable: true, get: function () { return transformers_1.BodyMaskFromLabelsTag; } });
var theme_1 = require("./theme.js");
Object.defineProperty(exports, "BodyLabelColorThemeProvider", { enumerable: true, get: function () { return theme_1.BodyLabelColorThemeProvider; } });
Object.defineProperty(exports, "BodyLabelColorThemeParams", { enumerable: true, get: function () { return theme_1.BodyLabelColorThemeParams; } });
var labels_1 = require("./labels.js");
Object.defineProperty(exports, "BodyLabels", { enumerable: true, get: function () { return labels_1.BodyLabels; } });
var mask_compute_1 = require("./internal/mask-compute.js");
Object.defineProperty(exports, "computeBodyMask", { enumerable: true, get: function () { return mask_compute_1.computeBodyMask; } });
Object.defineProperty(exports, "buildCroppedMaskVolume", { enumerable: true, get: function () { return mask_compute_1.buildCroppedMaskVolume; } });
Object.defineProperty(exports, "scatterToFullBox", { enumerable: true, get: function () { return mask_compute_1.scatterToFullBox; } });
var candidates_1 = require("../candidates.js");
Object.defineProperty(exports, "computeCandidates", { enumerable: true, get: function () { return candidates_1.computeCandidates; } });
var volume_edit_1 = require("./internal/volume-edit.js");
Object.defineProperty(exports, "flipHandednessInPlace", { enumerable: true, get: function () { return volume_edit_1.flipHandednessInPlace; } });
Object.defineProperty(exports, "removeDustInPlace", { enumerable: true, get: function () { return volume_edit_1.removeDustInPlace; } });
Object.defineProperty(exports, "recomputeStats", { enumerable: true, get: function () { return volume_edit_1.recomputeStats; } });
var export_1 = require("./internal/export.js");
Object.defineProperty(exports, "exportBodyMasks", { enumerable: true, get: function () { return export_1.exportBodyMasks; } });
Object.defineProperty(exports, "bodyMaskFileName", { enumerable: true, get: function () { return export_1.bodyMaskFileName; } });
Object.defineProperty(exports, "downloadVolumeMrc", { enumerable: true, get: function () { return export_1.downloadVolumeMrc; } });
Object.defineProperty(exports, "maskBaseName", { enumerable: true, get: function () { return export_1.maskBaseName; } });
Object.defineProperty(exports, "orderBodiesBySize", { enumerable: true, get: function () { return export_1.orderBodiesBySize; } });
Object.defineProperty(exports, "writeBodyMaskMrc", { enumerable: true, get: function () { return export_1.writeBodyMaskMrc; } });
