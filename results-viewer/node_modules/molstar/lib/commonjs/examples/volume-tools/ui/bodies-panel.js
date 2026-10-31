"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BodiesPanel = BodiesPanel;
const tslib_1 = require("tslib");
const jsx_runtime_1 = require("react/jsx-runtime");
const react_1 = require("react");
const ReactDOM = tslib_1.__importStar(require("react-dom"));
const volume_1 = require("../../../mol-model/volume.js");
const file_1 = require("../../../mol-plugin-state/actions/file.js");
const state_1 = require("../../../mol-plugin/behavior/static/state.js");
const assets_1 = require("../../../mol-util/assets.js");
const color_1 = require("../../../mol-util/color/index.js");
const uuid_1 = require("../../../mol-util/uuid.js");
const segmentor_1 = require("../../../extensions/volume-tools/segmentor/index.js");
const drawing_canvas_1 = require("./drawing-canvas.js");
const panel_styles_1 = require("./panel-styles.js");
const DEFERRED_THRESHOLD_PREVIEW_DIMENSION = 280;
const FALLBACK_COLOR = '#FF6B00';
function BodiesPanel({ plugin, manager }) {
    var _a, _b, _c, _d, _e;
    const [state, setState] = (0, react_1.useState)(manager.state);
    const [previewViewId, setPreviewViewId] = (0, react_1.useState)(null);
    const [busy, setBusy] = (0, react_1.useState)(null);
    const [dustMinVoxels, setDustMinVoxels] = (0, react_1.useState)(100);
    const [dustResult, setDustResult] = (0, react_1.useState)(null);
    const [exportOptions, setExportOptions] = (0, react_1.useState)({ bundleZip: true, compress: false });
    const [thresholdDraft, setThresholdDraft] = (0, react_1.useState)(null);
    const [, forceUpdate] = (0, react_1.useState)(0);
    const volumeInputRef = (0, react_1.useRef)(null);
    (0, react_1.useEffect)(() => {
        const sub = manager.behaviors.state.subscribe(setState);
        return () => sub.unsubscribe();
    }, [manager]);
    // Re-render when plugin state changes (e.g. visibility toggled via Molstar UI)
    (0, react_1.useEffect)(() => {
        const sub = plugin.state.data.events.changed.subscribe(() => forceUpdate(n => n + 1));
        return () => sub.unsubscribe();
    }, [plugin]);
    // Auto-select the first (source) volume on load
    (0, react_1.useEffect)(() => {
        const sub = plugin.managers.volume.hierarchy.behaviors.selection.subscribe(() => {
            const volumes = plugin.managers.volume.hierarchy.current.volumes.filter(v => !(0, segmentor_1.isBodyMaskCell)(v.cell));
            const target = manager.state.targetVolumeRef;
            const targetExists = !!target && volumes.some(v => v.cell.transform.ref === target);
            if (volumes.length > 0 && !targetExists)
                void manager.setTargetVolume(volumes[0].cell.transform.ref);
            else if (volumes.length === 0 && target)
                void manager.setTargetVolume(undefined);
        });
        return () => sub.unsubscribe();
    }, [plugin, manager]);
    // Ctrl/Cmd+Z undoes the last body change unless a text field has focus
    (0, react_1.useEffect)(() => {
        const onKeyDown = (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey)
                return;
            const target = e.target;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'))
                return;
            if (manager.state.busy || manager.state.undoDepth === 0)
                return;
            e.preventDefault();
            void manager.undo();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [manager]);
    // Forget the previewed view when the active body changes
    (0, react_1.useEffect)(() => { setPreviewViewId(null); }, [state.activeBodyId]);
    const run = (0, react_1.useCallback)(async (key, action) => {
        setBusy(key);
        try {
            await action();
        }
        catch (e) {
            alert(String(e));
        }
        finally {
            setBusy(null);
        }
    }, []);
    const handleOpenVolume = (0, react_1.useCallback)(async (e) => {
        var _a;
        const file = (_a = e.target.files) === null || _a === void 0 ? void 0 : _a[0];
        if (!file)
            return;
        e.target.value = '';
        await plugin.clear();
        await manager.setTargetVolume(undefined);
        try {
            await plugin.runTask(plugin.state.data.applyAction(file_1.OpenFiles, {
                files: [assets_1.Asset.File(file)],
                format: { name: 'auto', params: {} },
                visuals: true,
            }));
        }
        catch (err) {
            alert(String(err));
        }
    }, [plugin, manager]);
    const volumeObj = state.targetVolumeRef
        ? (_a = plugin.state.data.select(state.targetVolumeRef)[0]) === null || _a === void 0 ? void 0 : _a.obj
        : undefined;
    const volumeLabel = (_b = volumeObj === null || volumeObj === void 0 ? void 0 : volumeObj.label) !== null && _b !== void 0 ? _b : 'Volume';
    const volumeHidden = state.targetVolumeRef ? !!((_c = plugin.state.data.cells.get(state.targetVolumeRef)) === null || _c === void 0 ? void 0 : _c.state.isHidden) : false;
    const volStats = volumeObj === null || volumeObj === void 0 ? void 0 : volumeObj.data.grid.stats;
    const dimensions = volumeObj === null || volumeObj === void 0 ? void 0 : volumeObj.data.grid.cells.space.dimensions;
    const deferThresholdSliderPreview = !!dimensions && Math.max(...dimensions) > DEFERRED_THRESHOLD_PREVIEW_DIMENSION;
    const thresholdAbs = volStats ? volume_1.Volume.IsoValue.toAbsolute(state.threshold, volStats).absoluteValue : null;
    const thresholdShown = thresholdDraft !== null && thresholdDraft !== void 0 ? thresholdDraft : thresholdAbs;
    const thresholdSigma = (volStats && thresholdShown !== null && volStats.sigma > 0) ? (thresholdShown - volStats.mean) / volStats.sigma : null;
    const activeBody = state.bodies.find(b => b.id === state.activeBodyId);
    const activeColor = activeBody ? color_1.Color.toHexStyle(activeBody.color) : FALLBACK_COLOR;
    const previewView = previewViewId ? activeBody === null || activeBody === void 0 ? void 0 : activeBody.views.find(v => v.id === previewViewId) : undefined;
    const exportable = state.bodies.filter(b => b.voxelCount > 0).length;
    const hasRemainder = state.bodies.some(b => b.remainder);
    const anyBusy = !!busy || state.busy;
    const viewportEl = ((_e = (_d = plugin.layout.root) === null || _d === void 0 ? void 0 : _d.querySelector('.msp-viewport')) !== null && _e !== void 0 ? _e : document.querySelector('.msp-viewport'));
    const handlePolygonComplete = (0, react_1.useCallback)((polygon, canvasW, canvasH) => {
        var _a;
        const cam = (_a = plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.camera;
        const body = manager.activeBody;
        if (!cam || !body)
            return;
        const vp = cam.viewport;
        manager.setDrawing(false);
        void manager.addView(body.id, {
            id: uuid_1.UUID.create22(),
            label: `View ${body.views.length + 1}`,
            polygon, canvasWidth: canvasW, canvasHeight: canvasH,
            viewportWidth: vp.width, viewportHeight: vp.height,
            cameraSnapshot: cam.getSnapshot(),
        });
    }, [plugin, manager]);
    const commitThreshold = (0, react_1.useCallback)((value) => {
        setThresholdDraft(null);
        manager.setThreshold(volume_1.Volume.IsoValue.absolute(value));
    }, [manager]);
    const handleThresholdSliderChange = (0, react_1.useCallback)((value) => {
        if (deferThresholdSliderPreview)
            setThresholdDraft(value);
        else
            commitThreshold(value);
    }, [deferThresholdSliderPreview, commitThreshold]);
    const flushThresholdDraft = (0, react_1.useCallback)(() => {
        if (thresholdDraft !== null)
            commitThreshold(thresholdDraft);
    }, [thresholdDraft, commitThreshold]);
    return ((0, jsx_runtime_1.jsxs)("div", { style: { padding: '8px', fontFamily: 'sans-serif', fontSize: '13px', color: '#ccc' }, children: [(0, jsx_runtime_1.jsx)("input", { ref: volumeInputRef, type: 'file', accept: '.mrc,.ccp4,.map,.dsn6,.brix,.dx,.dxbin,.cub,.cube,.gz', style: { display: 'none' }, onChange: handleOpenVolume }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '4px', marginBottom: '2px' }, children: [(0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, background: '#1e5230' }, onClick: () => { var _a; return (_a = volumeInputRef.current) === null || _a === void 0 ? void 0 : _a.click(); }, children: "Open Volume" }), state.targetVolumeRef && ((0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, background: volumeHidden ? '#444' : '#225' }, title: volumeHidden ? 'Show volume' : 'Hide volume', onClick: () => (0, state_1.setSubtreeVisibility)(plugin.state.data, state.targetVolumeRef, !volumeHidden), children: volumeHidden ? '○' : '●' }))] }), state.targetVolumeRef && ((0, jsx_runtime_1.jsxs)("div", { style: { fontSize: '11px', marginBottom: '8px', color: '#7c7', wordBreak: 'break-all' }, children: [volumeLabel, dimensions && (0, jsx_runtime_1.jsxs)("span", { style: { color: '#666' }, children: [" \u00B7 ", dimensions.join('×')] })] })), state.targetVolumeRef && volStats && ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(panel_styles_1.SectionDivider, { label: 'Source volume' }), (0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Threshold:\u00A0", (0, jsx_runtime_1.jsx)("input", { type: 'number', step: volStats.sigma / 20 || 0.001, style: panel_styles_1.numInputStyle, value: thresholdShown !== null ? parseFloat(thresholdShown.toPrecision(5)) : '', onChange: e => { const v = parseFloat(e.target.value); if (!isNaN(v))
                                    commitThreshold(v); } }), thresholdSigma !== null && (0, jsx_runtime_1.jsxs)("span", { style: { color: '#888' }, children: ["\u00A0(", thresholdSigma.toFixed(1), "\u03C3)"] })] }), (0, jsx_runtime_1.jsx)("input", { type: 'range', min: volStats.min, max: volStats.max, step: volStats.sigma / 20 || 0.001, style: { width: '100%' }, value: thresholdShown !== null && thresholdShown !== void 0 ? thresholdShown : volStats.mean, onChange: e => handleThresholdSliderChange(Number(e.target.value)), onPointerUp: flushThresholdDraft, onKeyUp: flushThresholdDraft }), deferThresholdSliderPreview && ((0, jsx_runtime_1.jsx)("p", { style: panel_styles_1.hintStyle, children: "Large volume: the slider updates the numeric threshold immediately and refreshes the surface on release." })), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '4px', margin: '8px 0 4px' }, children: [(0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, background: '#1a1a2e' }, disabled: anyBusy, title: 'Mirror the source volume along X (cannot be undone)', onClick: () => void run('flip', () => manager.flipHandedness()), children: busy === 'flip' ? '⏳ Flipping…' : '↔ Flip Handedness' }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, background: '#152a1a' }, disabled: anyBusy, title: 'Download the source volume as MRC, including dust removal and flips', onClick: () => manager.saveVolume(), children: "\u2B07 Save Volume MRC" })] }), (0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Remove dust \u2014 min size: ", dustMinVoxels, " voxels (uses threshold above)"] }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '4px', alignItems: 'center' }, children: [(0, jsx_runtime_1.jsx)("input", { type: 'range', min: 1, max: 10000, step: 1, style: { flex: 1 }, value: dustMinVoxels, onChange: e => setDustMinVoxels(Number(e.target.value)) }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, background: '#2a1a0a', minWidth: '120px' }, disabled: anyBusy, title: 'Zero isolated blobs smaller than the minimum in the source volume (cannot be undone)', onClick: () => void run('dust', async () => setDustResult(await manager.removeDust(dustMinVoxels))), children: busy === 'dust' ? '⏳ Removing…' : '✦ Remove Dust' })] }), dustResult !== null && (0, jsx_runtime_1.jsx)("p", { style: panel_styles_1.hintStyle, children: dustResult > 0 ? `Removed ${dustResult.toLocaleString()} dust voxels.` : 'No dust found at this threshold.' }), (0, jsx_runtime_1.jsx)(panel_styles_1.SectionDivider, { label: `Bodies (${state.bodies.length})` }), state.bodies.length > 1 && ((0, jsx_runtime_1.jsx)("p", { style: { ...panel_styles_1.hintStyle, margin: '0 0 4px' }, children: "Resolved top to bottom: where polygons overlap, the upper body wins." })), state.bodies.map((body, index) => ((0, jsx_runtime_1.jsx)(BodyRow, { body: body, index: index, state: state, manager: manager, busy: anyBusy }, body.id))), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '4px', marginTop: '4px' }, children: [(0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, background: '#1a3a6a' }, disabled: anyBusy, onClick: () => manager.addBody(), children: "+ Add body" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, background: hasRemainder ? '#222' : '#3a2608' }, disabled: anyBusy || hasRemainder, title: hasRemainder ? 'A remainder body already exists' : 'Add a body that takes every voxel above the threshold not claimed by other bodies', onClick: () => void run('remainder', () => manager.addRemainderBody()), children: "\u2726 Add remainder body" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, background: '#2a2a3a' }, disabled: anyBusy || state.undoDepth === 0, title: 'Undo the last body change (Ctrl/Cmd+Z)', onClick: () => void run('undo', () => manager.undo()), children: "\u21B6" })] }), activeBody && ((0, jsx_runtime_1.jsx)(BodySettings, { body: activeBody, state: state, manager: manager, busy: anyBusy, previewViewId: previewViewId, setPreviewViewId: setPreviewViewId })), (0, jsx_runtime_1.jsx)(panel_styles_1.SectionDivider, { label: 'Mask' }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '16px' }, children: [(0, jsx_runtime_1.jsxs)("div", { style: { flex: 1 }, children: [(0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Extend: ", state.defaults.extend, " vx"] }), (0, jsx_runtime_1.jsx)("input", { type: 'range', min: '0', max: '30', step: '1', style: { width: '100%' }, value: state.defaults.extend, onChange: e => manager.setDefaults({ ...state.defaults, extend: Number(e.target.value) }) })] }), (0, jsx_runtime_1.jsxs)("div", { style: { flex: 1 }, children: [(0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Soft edge: ", state.defaults.softEdge, " vx"] }), (0, jsx_runtime_1.jsx)("input", { type: 'range', min: '0', max: '30', step: '1', style: { width: '100%' }, value: state.defaults.softEdge, onChange: e => manager.setDefaults({ ...state.defaults, softEdge: Number(e.target.value) }) })] })] }), (0, jsx_runtime_1.jsx)("label", { style: panel_styles_1.labelStyle, children: "Preview mask" }), (0, jsx_runtime_1.jsx)("div", { style: { display: 'flex', gap: '4px' }, children: ['none', 'active', 'all'].map(mode => ((0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, flex: 1, fontSize: '11px',
                                background: state.preview === mode ? '#334' : '#282828',
                                outline: state.preview === mode ? '1px solid #667' : 'none' }, onClick: () => manager.setPreview(mode), children: mode === 'none' ? 'None' : mode === 'active' ? 'Active body' : 'All bodies' }, mode))) }), state.message && (0, jsx_runtime_1.jsx)("p", { style: panel_styles_1.hintStyle, children: state.message }), (0, jsx_runtime_1.jsx)(panel_styles_1.SectionDivider, { label: 'Export' }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '12px', fontSize: '11px', marginBottom: '6px' }, children: [(0, jsx_runtime_1.jsxs)("label", { style: { cursor: 'pointer' }, children: [(0, jsx_runtime_1.jsx)("input", { type: 'checkbox', checked: exportOptions.bundleZip, onChange: e => setExportOptions({ ...exportOptions, bundleZip: e.target.checked }) }), " Bundle as zip"] }), (0, jsx_runtime_1.jsxs)("label", { style: { cursor: 'pointer', color: exportOptions.bundleZip ? '#ccc' : '#666' }, children: [(0, jsx_runtime_1.jsx)("input", { type: 'checkbox', checked: exportOptions.compress, disabled: !exportOptions.bundleZip, onChange: e => setExportOptions({ ...exportOptions, compress: e.target.checked }) }), " Compress (slow)"] })] }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, width: '100%', padding: '8px', fontSize: '13px', background: exportable > 0 ? '#1a3a22' : '#222' }, disabled: anyBusy || exportable === 0, title: 'One MRC mask per body on the source grid, largest body first', onClick: () => void run('export', () => manager.exportMasks(exportOptions)), children: busy === 'export' ? '⏳ Exporting…' : `⬇ Export ${exportable} mask${exportable === 1 ? '' : 's'}` }), exportable === 1 && (0, jsx_runtime_1.jsx)("p", { style: panel_styles_1.hintStyle, children: "Multi-body refinement needs at least two bodies." }), (0, jsx_runtime_1.jsx)(StatusText, { state: state })] })), (state.isDrawing || previewView) && viewportEl && ReactDOM.createPortal((0, jsx_runtime_1.jsx)(drawing_canvas_1.DrawingCanvas, { color: activeColor, previewMask: state.isDrawing ? undefined : previewView, onPolygonComplete: state.isDrawing ? handlePolygonComplete : undefined }), viewportEl)] }));
}
function BodyRow({ body, index, state, manager, busy }) {
    const isActive = body.id === state.activeBodyId;
    const previewed = state.preview === 'all' || (state.preview === 'active' && isActive);
    const total = Math.max(1, state.stats.candidates);
    const detail = body.remainder ? 'rest' : `${body.views.length} view${body.views.length === 1 ? '' : 's'}`;
    return ((0, jsx_runtime_1.jsxs)("div", { style: { ...panel_styles_1.rowStyle, cursor: 'pointer', outline: isActive ? `1px solid ${color_1.Color.toHexStyle(body.color)}` : 'none' }, onClick: () => manager.setActiveBody(body.id), title: isActive ? 'Active body' : 'Click to make this the active body', children: [(0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }, children: [(0, jsx_runtime_1.jsx)("input", { type: 'color', value: color_1.Color.toHexStyle(body.color), title: 'Body color', style: { width: '18px', height: '18px', padding: 0, border: 'none', background: 'none', cursor: 'pointer', flexShrink: 0 }, onClick: e => e.stopPropagation(), onChange: e => void manager.setBodyColor(body.id, color_1.Color.fromHexStyle(e.target.value)) }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', flexDirection: 'column', minWidth: 0 }, children: [(0, jsx_runtime_1.jsx)("span", { style: { fontSize: '12px', fontWeight: isActive ? 600 : 400, color: isActive ? '#fff' : '#ccc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: body.name }), (0, jsx_runtime_1.jsxs)("span", { style: { fontSize: '10px', color: '#888', whiteSpace: 'nowrap' }, children: [detail, " \u00B7 ", body.voxelCount.toLocaleString(), " vx \u00B7 ", (100 * body.voxelCount / total).toFixed(1), "%"] })] })] }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '2px', flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: '#2a2a3a' }, disabled: busy || index === 0, title: 'Move up (higher priority)', onClick: e => { e.stopPropagation(); void manager.moveBody(body.id, -1); }, children: "\u25B2" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: '#2a2a3a' }, disabled: busy || index === state.bodies.length - 1, title: 'Move down (lower priority)', onClick: e => { e.stopPropagation(); void manager.moveBody(body.id, 1); }, children: "\u25BC" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: previewed ? '#1a4f7a' : '#2a2a3a' }, title: 'Preview this body mask', onClick: e => {
                            e.stopPropagation();
                            if (previewed && state.preview === 'active')
                                void manager.setPreview('none');
                            else {
                                manager.setActiveBody(body.id);
                                void manager.setPreview('active');
                            }
                        }, children: "\uD83D\uDC41" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: '#4a1a1a' }, disabled: busy, title: 'Remove body', onClick: e => { e.stopPropagation(); void manager.removeBody(body.id); }, children: "\u2715" })] })] }));
}
function BodySettings({ body, state, manager, busy, previewViewId, setPreviewViewId }) {
    var _a, _b;
    const custom = body.extend !== undefined || body.softEdge !== undefined;
    const extend = (_a = body.extend) !== null && _a !== void 0 ? _a : state.defaults.extend;
    const softEdge = (_b = body.softEdge) !== null && _b !== void 0 ? _b : state.defaults.softEdge;
    const color = color_1.Color.toHexStyle(body.color);
    return ((0, jsx_runtime_1.jsxs)("div", { style: { border: `1px solid ${color}`, borderRadius: '4px', padding: '6px 8px', background: '#1a1a1a', marginTop: '6px' }, children: [(0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Name:\u00A0", (0, jsx_runtime_1.jsx)("input", { type: 'text', style: { ...panel_styles_1.numInputStyle, width: '140px' }, value: body.name, onChange: e => manager.renameBody(body.id, e.target.value) })] }), body.remainder ? ((0, jsx_runtime_1.jsx)("p", { style: panel_styles_1.hintStyle, children: "Takes every voxel above the threshold that no other body claims." })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("label", { style: { ...panel_styles_1.labelStyle, marginTop: '8px' }, children: ["Views (", body.views.length, ") \u2014 voxels inside all views belong to this body"] }), body.views.map((v, idx) => ((0, jsx_runtime_1.jsxs)("div", { style: { ...panel_styles_1.rowStyle, cursor: 'pointer', outline: previewViewId === v.id ? `1px solid ${color}` : 'none' }, onClick: () => { setPreviewViewId(previewViewId === v.id ? null : v.id); manager.flyTo(v); }, title: 'Click to show this view', children: [(0, jsx_runtime_1.jsxs)("span", { style: { fontSize: '11px' }, children: ["#", idx + 1, " ", v.label, v.inverted ? ' ⊘' : ''] }), (0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '2px' }, children: [(0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: v.inverted ? '#664400' : '#2a2a3a' }, disabled: busy, title: v.inverted ? 'Inverted — click to select inside again' : 'Invert: select outside this polygon', onClick: e => { e.stopPropagation(); void manager.invertView(body.id, v.id); }, children: "\u2298" }), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.smallBtnStyle, background: '#4a1a1a' }, disabled: busy, title: 'Remove view', onClick: e => { e.stopPropagation(); void manager.removeView(body.id, v.id); if (previewViewId === v.id)
                                            setPreviewViewId(null); }, children: "\u2715" })] })] }, v.id))), (0, jsx_runtime_1.jsx)("button", { style: { ...panel_styles_1.btnStyle, background: state.isDrawing ? '#b85000' : '#333', width: '100%', marginTop: '4px' }, disabled: busy, title: 'Draw a polygon over the viewport; rotate and add more views to intersect them', onClick: () => { manager.setDrawing(!state.isDrawing); setPreviewViewId(null); }, children: state.isDrawing ? '✏ Drawing active — click to stop' : `✏ Draw polygon for ${body.name}` }), state.isDrawing && ((0, jsx_runtime_1.jsx)("p", { style: { color: '#888', fontSize: '11px', margin: '4px 0 0' }, children: "Click to add vertices \u00B7 Double-click or near start to close \u00B7 Esc cancels" }))] })), (0, jsx_runtime_1.jsxs)("label", { style: { ...panel_styles_1.labelStyle, cursor: 'pointer', marginTop: '8px' }, children: [(0, jsx_runtime_1.jsx)("input", { type: 'checkbox', checked: custom, onChange: e => void manager.setBodyMaskParams(body.id, e.target.checked ? { extend, softEdge } : {}) }), "\u00A0Custom extend / soft edge for this body"] }), custom && ((0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', gap: '16px' }, children: [(0, jsx_runtime_1.jsxs)("div", { style: { flex: 1 }, children: [(0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Extend: ", extend, " vx"] }), (0, jsx_runtime_1.jsx)("input", { type: 'range', min: '0', max: '30', step: '1', style: { width: '100%' }, value: extend, onChange: e => void manager.setBodyMaskParams(body.id, { extend: Number(e.target.value), softEdge }) })] }), (0, jsx_runtime_1.jsxs)("div", { style: { flex: 1 }, children: [(0, jsx_runtime_1.jsxs)("label", { style: panel_styles_1.labelStyle, children: ["Soft edge: ", softEdge, " vx"] }), (0, jsx_runtime_1.jsx)("input", { type: 'range', min: '0', max: '30', step: '1', style: { width: '100%' }, value: softEdge, onChange: e => void manager.setBodyMaskParams(body.id, { extend, softEdge: Number(e.target.value) }) })] })] }))] }));
}
function StatusText({ state }) {
    const { candidates, unassigned } = state.stats;
    const pct = candidates > 0 ? (100 * unassigned / candidates).toFixed(1) : '0';
    const empty = state.bodies.filter(b => b.voxelCount === 0);
    return ((0, jsx_runtime_1.jsxs)("p", { style: { ...panel_styles_1.hintStyle, marginTop: '10px' }, children: [state.busy && (0, jsx_runtime_1.jsx)(jsx_runtime_1.Fragment, { children: "\u23F3 Updating bodies\u2026 " }), unassigned.toLocaleString(), " of ", candidates.toLocaleString(), " voxels above threshold unassigned (", pct, "%).", empty.length > 0 && (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [" Empty: ", empty.map(b => b.name).join(', '), "."] })] }));
}
