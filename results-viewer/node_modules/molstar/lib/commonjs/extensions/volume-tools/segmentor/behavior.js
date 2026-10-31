"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolumeSegmentorBehavior = void 0;
const behavior_1 = require("../../../mol-plugin/behavior/behavior.js");
const manager_1 = require("./manager.js");
const theme_1 = require("./theme.js");
/**
 * Registers the body-label color theme and creates the `VolumeSegmentorManager` for the plugin
 * (available via `VolumeSegmentorManager.get(plugin)`). `BodyMaskFromLabels` is a BuiltIn
 * transformer, registered at module load. For a full interactive UI, see `src/examples/volume-tools/`.
 */
exports.VolumeSegmentorBehavior = behavior_1.PluginBehavior.create({
    name: 'volume-segmentor',
    category: 'misc',
    display: { name: 'Volume Segmentor', description: 'Interactive segmentation of a volume into soft-edged body masks.' },
    ctor: class extends behavior_1.PluginBehavior.Handler {
        register() {
            this.manager = new manager_1.VolumeSegmentorManager(this.ctx);
            manager_1.VolumeSegmentorManager.register(this.ctx, this.manager);
            this.ctx.representation.volume.themes.colorThemeRegistry.add(theme_1.BodyLabelColorThemeProvider);
        }
        unregister() {
            var _a;
            this.ctx.representation.volume.themes.colorThemeRegistry.remove(theme_1.BodyLabelColorThemeProvider);
            manager_1.VolumeSegmentorManager.unregister(this.ctx);
            (_a = this.manager) === null || _a === void 0 ? void 0 : _a.dispose();
            this.manager = undefined;
        }
    },
    params: () => ({}),
});
