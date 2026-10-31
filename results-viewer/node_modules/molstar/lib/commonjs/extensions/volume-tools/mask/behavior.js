"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolumeMaskBehavior = void 0;
const behavior_1 = require("../../../mol-plugin/behavior/behavior.js");
const theme_1 = require("./theme.js");
/** PluginBehavior that marks the mask tool as active in the plugin. */
exports.VolumeMaskBehavior = behavior_1.PluginBehavior.create({
    name: 'volume-mask-behavior',
    category: 'misc',
    display: { name: 'Volume Mask Creator' },
    ctor: class extends behavior_1.PluginBehavior.Handler {
        // MaskVolumeFromSource is a BuiltIn transformer, registered at module load.
        register() {
            this.ctx.representation.volume.themes.colorThemeRegistry.add(theme_1.MaskSelectionColorThemeProvider);
        }
        unregister() {
            this.ctx.representation.volume.themes.colorThemeRegistry.remove(theme_1.MaskSelectionColorThemeProvider);
        }
    },
    params: () => ({}),
});
