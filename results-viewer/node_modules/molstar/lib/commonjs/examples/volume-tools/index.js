"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
const tslib_1 = require("tslib");
const React = tslib_1.__importStar(require("react"));
const ReactDOM = tslib_1.__importStar(require("react-dom"));
const mol_plugin_ui_1 = require("../../mol-plugin-ui/index.js");
const react18_1 = require("../../mol-plugin-ui/react18.js");
const spec_1 = require("../../mol-plugin-ui/spec.js");
const config_1 = require("../../mol-plugin/config.js");
const spec_2 = require("../../mol-plugin/spec.js");
const mask_1 = require("../../extensions/volume-tools/mask/index.js");
const segmentor_1 = require("../../extensions/volume-tools/segmentor/index.js");
const controller_1 = require("./controller.js");
const bodies_panel_1 = require("./ui/bodies-panel.js");
const mask_panel_1 = require("./ui/mask-panel.js");
require("../../mol-plugin-ui/skin/light.scss");
require("./index.html");
require("./tool.html");
const Tools = {
    mask: {
        name: 'Mask Creator',
        behavior: spec_2.PluginSpec.Behavior(mask_1.VolumeMaskBehavior),
        panel: plugin => {
            const controller = new controller_1.VolumeMaskController(plugin);
            return {
                element: React.createElement(mask_panel_1.MaskCreatorPanel, { plugin, controller }),
                globals: { maskController: controller },
            };
        },
    },
    segmentor: {
        name: 'Segmentor',
        behavior: spec_2.PluginSpec.Behavior(segmentor_1.VolumeSegmentorBehavior),
        panel: plugin => {
            const manager = segmentor_1.VolumeSegmentorManager.get(plugin);
            return {
                element: React.createElement(bodies_panel_1.BodiesPanel, { plugin, manager }),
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
    const spec = (0, spec_1.DefaultPluginUISpec)();
    const plugin = await (0, mol_plugin_ui_1.createPluginUI)({
        target: document.getElementById('app'),
        render: react18_1.renderReact18,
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
                [config_1.PluginConfig.Viewport.ShowAnimation, false],
                [config_1.PluginConfig.Viewport.ShowTrajectoryControls, false],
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
