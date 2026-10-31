/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { PluginBehavior } from '../../../mol-plugin/behavior/behavior.js';
import { VolumeSegmentorManager } from './manager.js';
import { BodyLabelColorThemeProvider } from './theme.js';
/**
 * Registers the body-label color theme and creates the `VolumeSegmentorManager` for the plugin
 * (available via `VolumeSegmentorManager.get(plugin)`). `BodyMaskFromLabels` is a BuiltIn
 * transformer, registered at module load. For a full interactive UI, see `src/examples/volume-tools/`.
 */
export const VolumeSegmentorBehavior = PluginBehavior.create({
    name: 'volume-segmentor',
    category: 'misc',
    display: { name: 'Volume Segmentor', description: 'Interactive segmentation of a volume into soft-edged body masks.' },
    ctor: class extends PluginBehavior.Handler {
        register() {
            this.manager = new VolumeSegmentorManager(this.ctx);
            VolumeSegmentorManager.register(this.ctx, this.manager);
            this.ctx.representation.volume.themes.colorThemeRegistry.add(BodyLabelColorThemeProvider);
        }
        unregister() {
            var _a;
            this.ctx.representation.volume.themes.colorThemeRegistry.remove(BodyLabelColorThemeProvider);
            VolumeSegmentorManager.unregister(this.ctx);
            (_a = this.manager) === null || _a === void 0 ? void 0 : _a.dispose();
            this.manager = undefined;
        }
    },
    params: () => ({}),
});
