/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Volume Tools — landing page (`index.html`) linking to one page per tool. Each tool runs in
 * its own document, so the two never share a plugin instance or a scene.
 *
 * Start:  npm run dev -- -e volume-tools
 * Serve:  http-server -p 1338 -g
 * Open:   http://localhost:1338/build/examples/volume-tools/
 *         (a tool page also takes ?url=<map.mrc> to load a volume right away)
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { createPluginUI } from '../../mol-plugin-ui/index.js';
import { renderReact18 } from '../../mol-plugin-ui/react18.js';
import { DefaultPluginUISpec } from '../../mol-plugin-ui/spec.js';
import { PluginConfig } from '../../mol-plugin/config.js';
import { PluginSpec } from '../../mol-plugin/spec.js';
import { VolumeMaskBehavior } from '../../extensions/volume-tools/mask/index.js';
import { VolumeSegmentorBehavior, VolumeSegmentorManager } from '../../extensions/volume-tools/segmentor/index.js';
import { VolumeMaskController } from './controller.js';
import { BodiesPanel } from './ui/bodies-panel.js';
import { MaskCreatorPanel } from './ui/mask-panel.js';
import '../../mol-plugin-ui/skin/light.scss';
import './index.html';
import './tool.html';
const Tools = {
    mask: {
        name: 'Mask Creator',
        behavior: PluginSpec.Behavior(VolumeMaskBehavior),
        panel: plugin => {
            const controller = new VolumeMaskController(plugin);
            return {
                element: React.createElement(MaskCreatorPanel, { plugin, controller }),
                globals: { maskController: controller },
            };
        },
    },
    segmentor: {
        name: 'Segmentor',
        behavior: PluginSpec.Behavior(VolumeSegmentorBehavior),
        panel: plugin => {
            const manager = VolumeSegmentorManager.get(plugin);
            return {
                element: React.createElement(BodiesPanel, { plugin, manager }),
                globals: { segmentorManager: manager },
            };
        },
    },
};
async function init() {
    var _a, _b, _c;
    const params = new URL(window.location.href).searchParams;
    const tool = Tools[(_a = params.get('tool')) !== null && _a !== void 0 ? _a : ''];
    if (!tool) {
        window.location.replace('./');
        return;
    }
    document.title = `${tool.name} — Volume Tools`;
    document.getElementById('tool-name').textContent = tool.name;
    const spec = DefaultPluginUISpec();
    const plugin = await createPluginUI({
        target: document.getElementById('app'),
        render: renderReact18,
        spec: {
            ...spec,
            behaviors: [...spec.behaviors, tool.behavior],
            layout: {
                initial: {
                    isExpanded: false, // stay inside #app; expanded mode is position: fixed
                    showControls: false, // hide Mol* built-in panels; we use our own
                },
            },
            components: {
                ...spec.components,
                viewport: { ...(_b = spec.components) === null || _b === void 0 ? void 0 : _b.viewport, controls: () => null },
            },
            config: [
                ...((_c = spec.config) !== null && _c !== void 0 ? _c : []),
                [PluginConfig.Viewport.ShowAnimation, false],
                [PluginConfig.Viewport.ShowTrajectoryControls, false],
            ],
        },
    });
    const { element, globals } = tool.panel(plugin);
    ReactDOM.render(element, document.getElementById('panel-root'));
    window.plugin = plugin;
    for (const [key, value] of Object.entries(globals))
        window[key] = value;
    const url = params.get('url');
    if (url)
        await loadVolume(plugin, url);
    console.log('Ready. Use the "Open Volume" button to load a local .mrc/.map file.');
}
async function loadVolume(plugin, url) {
    var _a;
    const data = await plugin.builders.data.download({ url, isBinary: true, label: url.split('/').pop() }, { state: { isGhost: true } });
    const provider = plugin.dataFormats.get('ccp4');
    if (!provider)
        return;
    const parsed = await provider.parse(plugin, data);
    await ((_a = provider.visuals) === null || _a === void 0 ? void 0 : _a.call(provider, plugin, parsed));
}
init().catch(console.error);
