"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Volume Mask Creator extension for Mol*
 *
 * For a full interactive UI, see `src/examples/volume-tools/`.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MaskSelectionColorThemeParams = exports.MaskSelectionColorThemeProvider = exports.MaskSelection = exports.MaskVolumeFromSource = exports.VolumeMaskBehavior = void 0;
var behavior_1 = require("./behavior.js");
Object.defineProperty(exports, "VolumeMaskBehavior", { enumerable: true, get: function () { return behavior_1.VolumeMaskBehavior; } });
var transformers_1 = require("./transformers.js");
Object.defineProperty(exports, "MaskVolumeFromSource", { enumerable: true, get: function () { return transformers_1.MaskVolumeFromSource; } });
var selection_1 = require("./selection.js");
Object.defineProperty(exports, "MaskSelection", { enumerable: true, get: function () { return selection_1.MaskSelection; } });
var theme_1 = require("./theme.js");
Object.defineProperty(exports, "MaskSelectionColorThemeProvider", { enumerable: true, get: function () { return theme_1.MaskSelectionColorThemeProvider; } });
Object.defineProperty(exports, "MaskSelectionColorThemeParams", { enumerable: true, get: function () { return theme_1.MaskSelectionColorThemeParams; } });
