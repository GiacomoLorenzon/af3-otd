"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolumeSegmentorManager = void 0;
exports.isBodyMaskCell = isBodyMaskCell;
const volume_1 = require("../../../mol-model/volume.js");
const component_1 = require("../../../mol-plugin-state/component.js");
const volume_representation_params_1 = require("../../../mol-plugin-state/helpers/volume-representation-params.js");
const objects_1 = require("../../../mol-plugin-state/objects.js");
const transforms_1 = require("../../../mol-plugin-state/transforms.js");
const mol_task_1 = require("../../../mol-task/index.js");
const color_1 = require("../../../mol-util/color/index.js");
const lists_1 = require("../../../mol-util/color/lists.js");
const candidates_1 = require("../candidates.js");
const export_1 = require("./internal/export.js");
const label_ops_1 = require("./internal/label-ops.js");
const soft_mask_1 = require("../soft-mask.js");
const volume_edit_1 = require("./internal/volume-edit.js");
const labels_1 = require("./labels.js");
const theme_1 = require("./theme.js");
const transformers_1 = require("./transformers.js");
const types_1 = require("./types.js");
const ThresholdPreviewDebounceMs = 75;
const MaxUndoDepth = 50;
const MaxPreviewAllBytes = 512 * 1024 * 1024;
const UnassignedColor = (0, color_1.Color)(0x9a9a9a);
const BodyPalette = lists_1.ColorLists['many-distinct'].list.map(e => Array.isArray(e) ? e[0] : e);
const managers = new WeakMap();
function defaultState() {
    return {
        targetVolumeRef: undefined,
        threshold: volume_1.Volume.IsoValue.relative(3),
        isDrawing: false,
        activeBodyId: undefined,
        bodies: [],
        defaults: { extend: 6, softEdge: 2, pruneBelowThreshold: true },
        preview: 'none',
        undoDepth: 0,
        stats: { candidates: 0, unassigned: 0, total: 0 },
        busy: false,
        version: 0,
        message: undefined,
    };
}
/** Sentinel for "no call in flight", so clearing the target is not mistaken for it. */
const NoPendingTarget = Symbol('no-pending-target');
/**
 * Drives interactive body segmentation of one volume. Bodies are defined by their view
 * polygons (plus an optional remainder body); voxel labels are recomputed from these
 * definitions after every change and kept in sync with the plugin state (colored source
 * surface, per-body mask previews).
 */
class VolumeSegmentorManager extends component_1.StatefulPluginComponent {
    static get(plugin) {
        return managers.get(plugin);
    }
    static register(plugin, manager) {
        managers.set(plugin, manager);
    }
    static unregister(plugin) {
        managers.delete(plugin);
    }
    constructor(plugin) {
        super(defaultState());
        this.plugin = plugin;
        this.behaviors = {
            state: this.ev.behavior(this.state),
        };
        this.candidates = new Int32Array(0);
        this.undoStack = [];
        this.previewRefs = new Map();
        this.themeSyncInFlight = false;
        this.pendingTargetRef = NoPendingTarget;
        this.thresholdInFlight = false;
        this.recomputing = false;
        this.recomputeQueued = false;
        // Representations can be created after the volume node; keep every isosurface of the
        // target colored by body label.
        this.subscribe(plugin.state.data.events.changed, () => {
            if (this.state.targetVolumeRef && !this.themeSyncInFlight)
                void this.applyThemeToVolume();
        });
    }
    update(patch) {
        if (this.updateState(patch))
            this.behaviors.state.next(this.state);
    }
    // --- data access ---
    get volume() {
        var _a, _b;
        const ref = this.state.targetVolumeRef;
        if (!ref)
            return undefined;
        return (_b = (_a = this.plugin.state.data.select(ref)[0]) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data;
    }
    get store() {
        const volume = this.volume;
        return volume && labels_1.BodyLabels.get(volume);
    }
    get thresholdAbs() {
        const volume = this.volume;
        if (!volume)
            return 0;
        return volume_1.Volume.IsoValue.toAbsolute(this.state.threshold, volume.grid.stats).absoluteValue;
    }
    get activeBody() {
        return this.state.bodies.find(b => b.id === this.state.activeBodyId);
    }
    /** Direct isosurface representations of the target volume (previews excluded). */
    get volumeIsosurfaceReprs() {
        const ref = this.state.targetVolumeRef;
        return ref ? this.volumeIsosurfaceReprsOf(ref) : [];
    }
    volumeIsosurfaceReprsOf(ref) {
        return this.volumeReprsOf(ref).filter(c => { var _a, _b; return ((_b = (_a = c.transform.params) === null || _a === void 0 ? void 0 : _a.type) === null || _b === void 0 ? void 0 : _b.name) === 'isosurface'; });
    }
    /** All representations of the volume at `ref` (previews excluded). */
    volumeReprsOf(ref) {
        const state = this.plugin.state.data;
        return state
            .selectQ(q => q.ofTransformer(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, ref))
            .filter(c => {
            // The nearest (non-decorator) volume ancestor must be the target itself:
            // representations of the body mask previews sit under their own derived volumes.
            let parent = state.cells.get(c.transform.parent);
            while (parent && parent.transform.ref !== ref) {
                if (objects_1.PluginStateObject.Volume.Data.is(parent.obj) && !parent.transform.transformer.definition.isDecorator)
                    return false;
                parent = state.cells.get(parent.transform.parent);
            }
            return !!parent;
        });
    }
    // --- target volume ---
    async setTargetVolume(ref) {
        if (this.pendingTargetRef === ref)
            return;
        this.pendingTargetRef = ref;
        try {
            await this.applyTargetVolume(ref);
        }
        finally {
            this.pendingTargetRef = NoPendingTarget;
        }
    }
    async applyTargetVolume(ref) {
        var _a, _b, _c, _d, _e, _f, _g;
        this.clearThresholdTimer();
        await this.removePreviews();
        this.undoStack = [];
        if (!ref) {
            this.candidates = new Int32Array(0);
            this.update({ ...defaultState() });
            return;
        }
        const volume = (_b = (_a = this.plugin.state.data.select(ref)[0]) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data;
        if (!volume)
            return;
        const store = labels_1.BodyLabels.ensure(volume);
        const { mean, sigma } = volume.grid.stats;
        // Adopt the iso value of an existing isosurface so the surface and the threshold agree.
        const existingIso = (_f = (_e = (_d = (_c = this.volumeIsosurfaceReprsOf(ref)[0]) === null || _c === void 0 ? void 0 : _c.transform.params) === null || _d === void 0 ? void 0 : _d.type) === null || _e === void 0 ? void 0 : _e.params) === null || _f === void 0 ? void 0 : _f.isoValue;
        const threshold = existingIso !== null && existingIso !== void 0 ? existingIso : volume_1.Volume.IsoValue.absolute(mean + 3 * sigma);
        this.candidates = (0, candidates_1.computeCandidates)(volume, volume_1.Volume.IsoValue.toAbsolute(threshold, volume.grid.stats).absoluteValue);
        this.update({
            ...defaultState(),
            targetVolumeRef: ref,
            threshold,
            bodies: store.bodies.slice(),
            activeBodyId: (_g = store.bodies[0]) === null || _g === void 0 ? void 0 : _g.id,
            version: store.version,
            stats: this.computeStats(store),
        });
        await this.applyThemeToVolume();
        if (store.bodies.length > 0)
            await this.recompute();
    }
    computeStats(store) {
        return {
            candidates: this.candidates.length,
            unassigned: (0, label_ops_1.countUnassigned)(store.labels, this.candidates),
            total: store.labels.length,
        };
    }
    /**
     * Colors the source isosurfaces by body label and disables wrapping across box faces.
     * Idempotent: only representations that are not set up yet are touched.
     */
    async applyThemeToVolume() {
        var _a, _b;
        const version = (_b = (_a = this.store) === null || _a === void 0 ? void 0 : _a.version) !== null && _b !== void 0 ? _b : 0;
        const reprs = this.volumeIsosurfaceReprs.filter(cell => {
            var _a, _b, _c;
            const params = cell.transform.params;
            return ((_a = params === null || params === void 0 ? void 0 : params.colorTheme) === null || _a === void 0 ? void 0 : _a.name) !== theme_1.BodyLabelColorThemeProvider.name || ((_c = (_b = params === null || params === void 0 ? void 0 : params.type) === null || _b === void 0 ? void 0 : _b.params) === null || _c === void 0 ? void 0 : _c.wrap) !== 'off';
        });
        if (reprs.length === 0)
            return;
        const isoValue = this.state.threshold;
        this.themeSyncInFlight = true;
        try {
            const builder = this.plugin.build();
            for (const cell of reprs) {
                builder.to(cell).update(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, old => ({
                    ...old,
                    type: { name: 'isosurface', params: { ...old.type.params, wrap: 'off', isoValue } },
                    colorTheme: { name: theme_1.BodyLabelColorThemeProvider.name, params: { unassignedColor: UnassignedColor, version } },
                }));
            }
            await builder.commit({ canUndo: false });
        }
        finally {
            this.themeSyncInFlight = false;
        }
    }
    async refreshTheme() {
        var _a, _b;
        const reprs = this.volumeIsosurfaceReprs;
        if (reprs.length === 0)
            return;
        const version = (_b = (_a = this.store) === null || _a === void 0 ? void 0 : _a.version) !== null && _b !== void 0 ? _b : 0;
        const builder = this.plugin.build();
        for (const cell of reprs) {
            builder.to(cell).update(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, old => ({
                ...old,
                colorTheme: old.colorTheme.name === theme_1.BodyLabelColorThemeProvider.name
                    ? { name: old.colorTheme.name, params: { ...old.colorTheme.params, version } }
                    : { name: theme_1.BodyLabelColorThemeProvider.name, params: { unassignedColor: UnassignedColor, version } },
            }));
        }
        await builder.commit({ canUndo: false });
    }
    // --- threshold ---
    /** Sets the threshold; the isosurface follows with a short debounce and bodies are recomputed. */
    setThreshold(value) {
        if (!this.state.targetVolumeRef)
            return;
        this.update({ threshold: value });
        this.pendingThreshold = value;
        this.clearThresholdTimer();
        this.thresholdTimer = setTimeout(() => {
            this.thresholdTimer = undefined;
            void this.flushThreshold();
        }, ThresholdPreviewDebounceMs);
    }
    clearThresholdTimer() {
        if (this.thresholdTimer !== undefined) {
            clearTimeout(this.thresholdTimer);
            this.thresholdTimer = undefined;
        }
    }
    async flushThreshold() {
        if (this.thresholdInFlight)
            return;
        this.thresholdInFlight = true;
        try {
            while (this.pendingThreshold) {
                const value = this.pendingThreshold;
                this.pendingThreshold = undefined;
                await this.applyThreshold(value);
            }
        }
        finally {
            this.thresholdInFlight = false;
            if (this.pendingThreshold)
                void this.flushThreshold();
        }
    }
    async applyThreshold(value) {
        const volume = this.volume;
        if (!volume)
            return;
        const reprs = this.volumeIsosurfaceReprs;
        if (reprs.length > 0) {
            const builder = this.plugin.build();
            for (const cell of reprs) {
                builder.to(cell).update(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, old => ({
                    ...old,
                    type: { name: 'isosurface', params: { ...old.type.params, isoValue: value } },
                }));
            }
            await builder.commit({ canUndo: false });
        }
        this.candidates = (0, candidates_1.computeCandidates)(volume, volume_1.Volume.IsoValue.toAbsolute(value, volume.grid.stats).absoluteValue);
        await this.recompute();
    }
    /**
     * Zeroes isolated blobs smaller than `minVoxels` (at the current threshold) in the source
     * volume itself, then rebuilds its representations and recomputes the bodies. Returns the
     * number of voxels zeroed. This edit cannot be undone.
     */
    async removeDust(minVoxels) {
        const ref = this.state.targetVolumeRef;
        const volume = this.volume;
        if (!ref || !volume)
            return 0;
        const thresholdAbs = this.thresholdAbs;
        const zeroed = await this.runBusy(mol_task_1.Task.create('Remove dust', async () => (0, volume_edit_1.removeDustInPlace)(volume, minVoxels, thresholdAbs)));
        if (zeroed === 0)
            return 0;
        this.candidates = (0, candidates_1.computeCandidates)(volume, thresholdAbs);
        await this.rebuildVolumeRepresentations(ref);
        await this.recompute();
        return zeroed;
    }
    /**
     * Mirrors the source volume along X to fix a map stored with the opposite handedness, then
     * rebuilds its representations and recomputes the bodies. View polygons are kept, so bodies
     * are relabelled against the mirrored data. This edit cannot be undone.
     */
    async flipHandedness() {
        const ref = this.state.targetVolumeRef;
        const volume = this.volume;
        if (!ref || !volume)
            return;
        await this.runBusy(mol_task_1.Task.create('Flip handedness', async () => (0, volume_edit_1.flipHandednessInPlace)(volume)));
        this.candidates = (0, candidates_1.computeCandidates)(volume, this.thresholdAbs);
        await this.rebuildVolumeRepresentations(ref);
        await this.recompute();
    }
    /** Downloads the source volume as MRC, including dust removal and handedness flips. */
    saveVolume() {
        const volume = this.volume;
        if (!volume)
            return;
        (0, export_1.downloadVolumeMrc)(volume, (0, export_1.maskBaseName)(volume.label));
    }
    /** Representations compare volumes by grid reference, so in-place edits need a rebuild. */
    async rebuildVolumeRepresentations(ref) {
        const reprs = this.volumeReprsOf(ref);
        if (reprs.length === 0)
            return;
        const saved = reprs.map(c => ({ transformer: c.transform.transformer, params: c.transform.params }));
        const remove = this.plugin.build();
        for (const c of reprs)
            remove.delete(c.transform.ref);
        await remove.commit({ canUndo: false });
        const add = this.plugin.build();
        for (const s of saved)
            add.to(ref).apply(s.transformer, s.params);
        await add.commit({ canUndo: false });
    }
    // --- body definitions ---
    snapshot(store) {
        this.undoStack.push(store.bodies.slice());
        if (this.undoStack.length > MaxUndoDepth)
            this.undoStack.shift();
    }
    async setBodies(store, bodies, recompute = true) {
        store.bodies = bodies;
        this.update({ bodies: bodies.slice(), undoDepth: this.undoStack.length });
        if (recompute)
            await this.recompute();
    }
    addBody(name, color) {
        const store = this.store;
        if (!store)
            return undefined;
        if (store.nextId > types_1.MaxBodyId) {
            this.update({ message: `At most ${types_1.MaxBodyId} bodies are supported.` });
            return undefined;
        }
        this.snapshot(store);
        const id = store.nextId++;
        const body = {
            id,
            name: name !== null && name !== void 0 ? name : `Body ${id}`,
            color: color !== null && color !== void 0 ? color : BodyPalette[(id - 1) % BodyPalette.length],
            views: [],
            remainder: false,
            voxelCount: 0,
        };
        void this.setBodies(store, [...store.bodies, body], false);
        this.update({ activeBodyId: id, message: undefined });
        return body;
    }
    /** Adds (or activates) the body that collects every voxel no other body claims. */
    async addRemainderBody(name) {
        const store = this.store;
        if (!store)
            return;
        const existing = store.bodies.find(b => b.remainder);
        if (existing) {
            this.update({ activeBodyId: existing.id });
            return;
        }
        const body = this.addBody(name !== null && name !== void 0 ? name : 'Remainder');
        if (!body)
            return;
        await this.setBodies(store, store.bodies.map(b => b.id === body.id ? { ...b, remainder: true } : b));
    }
    async removeBody(id) {
        var _a;
        const store = this.store;
        if (!store)
            return;
        this.snapshot(store);
        await this.removePreview(id);
        const bodies = store.bodies.filter(b => b.id !== id);
        if (this.state.activeBodyId === id)
            this.update({ activeBodyId: (_a = bodies[0]) === null || _a === void 0 ? void 0 : _a.id });
        await this.setBodies(store, bodies);
    }
    /** Moves a body up (`-1`) or down (`+1`) in the priority order. */
    async moveBody(id, delta) {
        const store = this.store;
        if (!store)
            return;
        const index = store.bodies.findIndex(b => b.id === id);
        const target = index + delta;
        if (index < 0 || target < 0 || target >= store.bodies.length)
            return;
        this.snapshot(store);
        const bodies = store.bodies.slice();
        [bodies[index], bodies[target]] = [bodies[target], bodies[index]];
        await this.setBodies(store, bodies);
    }
    setActiveBody(id) {
        this.update({ activeBodyId: id });
        void this.syncPreviews();
    }
    renameBody(id, name) {
        const store = this.store;
        if (!store)
            return;
        void this.setBodies(store, store.bodies.map(b => b.id === id ? { ...b, name } : b), false);
    }
    async setBodyColor(id, color) {
        const store = this.store;
        if (!store)
            return;
        store.bodies = store.bodies.map(b => b.id === id ? { ...b, color } : b);
        labels_1.BodyLabels.bump(store);
        this.update({ bodies: store.bodies.slice(), version: store.version });
        await this.refreshTheme();
        await this.syncPreviews();
    }
    /** Per-body extend / soft edge; `undefined` values fall back to the defaults. */
    async setBodyMaskParams(id, params) {
        const store = this.store;
        if (!store)
            return;
        store.bodies = store.bodies.map(b => b.id === id ? { ...b, extend: params.extend, softEdge: params.softEdge } : b);
        this.update({ bodies: store.bodies.slice() });
        await this.syncPreviews();
    }
    async setDefaults(defaults) {
        this.update({ defaults });
        await this.syncPreviews();
    }
    // --- views ---
    setDrawing(isDrawing) {
        this.update({ isDrawing });
    }
    async addView(bodyId, view) {
        const store = this.store;
        if (!store)
            return;
        this.snapshot(store);
        await this.setBodies(store, store.bodies.map(b => b.id === bodyId ? { ...b, views: [...b.views, view] } : b));
    }
    async removeView(bodyId, viewId) {
        const store = this.store;
        if (!store)
            return;
        this.snapshot(store);
        await this.setBodies(store, store.bodies.map(b => b.id === bodyId ? { ...b, views: b.views.filter(v => v.id !== viewId) } : b));
    }
    /** Toggles a view between selecting inside and outside its polygon. */
    async invertView(bodyId, viewId) {
        const store = this.store;
        if (!store)
            return;
        this.snapshot(store);
        await this.setBodies(store, store.bodies.map(b => b.id === bodyId
            ? { ...b, views: b.views.map(v => v.id === viewId ? { ...v, inverted: !v.inverted } : v) }
            : b));
    }
    flyTo(view, durationMs = 400) {
        var _a;
        (_a = this.plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.camera.setState(view.cameraSnapshot, durationMs);
    }
    async undo() {
        var _a;
        const store = this.store;
        const bodies = this.undoStack.pop();
        if (!store || !bodies)
            return;
        const activeBodyId = bodies.some(b => b.id === this.state.activeBodyId) ? this.state.activeBodyId : (_a = bodies[0]) === null || _a === void 0 ? void 0 : _a.id;
        this.update({ activeBodyId });
        await this.setBodies(store, bodies);
    }
    /** Removes all bodies. */
    async reset() {
        const store = this.store;
        if (!store)
            return;
        this.snapshot(store);
        await this.removePreviews();
        this.update({ activeBodyId: undefined, isDrawing: false });
        await this.setBodies(store, []);
    }
    // --- labels ---
    /** Recomputes all voxel labels from the body definitions (list order = priority). */
    async recompute() {
        if (this.recomputing) {
            this.recomputeQueued = true;
            return;
        }
        this.recomputing = true;
        try {
            do {
                this.recomputeQueued = false;
                await this.recomputeOnce();
            } while (this.recomputeQueued);
        }
        finally {
            this.recomputing = false;
        }
    }
    async recomputeOnce() {
        const volume = this.volume;
        const store = this.store;
        if (!volume || !store)
            return;
        const { labels } = store;
        const candidates = this.candidates;
        const bodies = store.bodies;
        await this.runBusy(mol_task_1.Task.create('Update bodies', async (ctx) => {
            labels.fill(0);
            for (const body of bodies) {
                if (body.remainder || body.views.length === 0)
                    continue;
                await (0, label_ops_1.assignPolygons)(labels, candidates, volume, body.views, body.id, 'unassigned-only', ctx);
            }
            const remainder = bodies.find(b => b.remainder);
            if (remainder)
                (0, label_ops_1.assignRemainder)(labels, candidates, remainder.id);
        }));
        const counts = (0, label_ops_1.countVoxels)(labels);
        store.bodies = store.bodies.map(b => b.voxelCount === counts[b.id] ? b : { ...b, voxelCount: counts[b.id] });
        labels_1.BodyLabels.bump(store);
        this.update({
            bodies: store.bodies.slice(),
            version: store.version,
            undoDepth: this.undoStack.length,
            stats: this.computeStats(store),
        });
        await this.refreshTheme();
        await this.syncPreviews();
    }
    async runBusy(task) {
        this.update({ busy: true });
        try {
            return await this.plugin.runTask(task);
        }
        finally {
            this.update({ busy: false });
        }
    }
    // --- mask previews ---
    async setPreview(preview) {
        this.update({ preview, message: undefined });
        await this.syncPreviews();
    }
    previewTargets() {
        const { preview, bodies, activeBodyId } = this.state;
        if (preview === 'none')
            return [];
        if (preview === 'active') {
            const active = bodies.find(b => b.id === activeBodyId);
            return active && active.voxelCount > 0 ? [active.id] : [];
        }
        return bodies.filter(b => b.voxelCount > 0).map(b => b.id);
    }
    estimatePreviewBytes(ids) {
        const volume = this.volume;
        const store = this.store;
        if (!volume || !store)
            return 0;
        const { space } = volume.grid.cells;
        let bytes = 0;
        for (const id of ids) {
            const body = store.bodies.find(b => b.id === id);
            const tight = (0, soft_mask_1.voxelBBox)(store.labels, space, id);
            if (!body || !tight)
                continue;
            const params = (0, export_1.resolveBodyMaskParams)(body, this.state.defaults);
            const box = (0, soft_mask_1.padGridBox)(tight, params.extend + params.softEdge + 1, space.dimensions);
            bytes += box.dims[0] * box.dims[1] * box.dims[2] * 4;
        }
        return bytes;
    }
    /** Creates, updates or removes per-body mask preview nodes to match the current state. */
    async syncPreviews() {
        const ref = this.state.targetVolumeRef;
        const store = this.store;
        if (!ref || !store)
            return;
        let targets = this.previewTargets();
        if (this.state.preview === 'all' && this.estimatePreviewBytes(targets) > MaxPreviewAllBytes) {
            this.update({ message: 'Previewing all bodies would need too much memory; showing the active body instead.' });
            const active = this.activeBody;
            targets = active && active.voxelCount > 0 ? [active.id] : [];
        }
        for (const id of Array.from(this.previewRefs.keys())) {
            if (!targets.includes(id))
                await this.removePreview(id);
        }
        for (const id of targets) {
            const body = store.bodies.find(b => b.id === id);
            if (!body)
                continue;
            const params = (0, export_1.resolveBodyMaskParams)(body, this.state.defaults);
            const transformParams = {
                bodyId: id,
                extend: params.extend,
                softEdge: params.softEdge,
                pruneBelowThreshold: params.pruneBelowThreshold,
                threshold: this.state.threshold,
                version: store.version,
            };
            const existing = this.previewRefs.get(id);
            if (existing && this.plugin.state.data.cells.has(existing.mask)) {
                const cell = this.plugin.state.data.cells.get(existing.mask);
                const old = cell.transform.params;
                const paramsChanged = old.version !== transformParams.version || old.extend !== transformParams.extend
                    || old.softEdge !== transformParams.softEdge || old.pruneBelowThreshold !== transformParams.pruneBelowThreshold
                    || !volume_1.Volume.IsoValue.areSame(old.threshold, transformParams.threshold, this.volume.grid.stats);
                const builder = this.plugin.build();
                if (paramsChanged)
                    builder.to(existing.mask).update(transformers_1.BodyMaskFromLabels, () => transformParams);
                builder.to(existing.repr).update(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, o => ({
                    ...o,
                    colorTheme: { name: 'uniform', params: { value: body.color } },
                }));
                await builder.commit({ canUndo: false });
                continue;
            }
            const mask = await this.plugin.build().to(ref)
                .apply(transformers_1.BodyMaskFromLabels, transformParams, { tags: transformers_1.BodyMaskFromLabelsTag })
                .commit({ canUndo: false });
            if (!mask.data)
                continue;
            const reprParams = (0, volume_representation_params_1.createVolumeRepresentationParams)(this.plugin, mask.data, {
                type: 'isosurface',
                typeParams: { isoValue: volume_1.Volume.IsoValue.absolute(0.5), alpha: 0.45, wrap: 'off' },
                color: 'uniform',
                colorParams: { value: body.color },
            });
            const repr = await this.plugin.build().to(mask.ref)
                .apply(transforms_1.StateTransforms.Representation.VolumeRepresentation3D, reprParams, { tags: transformers_1.BodyMaskFromLabelsTag })
                .commit({ canUndo: false });
            this.previewRefs.set(id, { mask: mask.ref, repr: repr.ref });
        }
    }
    async removePreview(id) {
        const refs = this.previewRefs.get(id);
        this.previewRefs.delete(id);
        if (!refs)
            return;
        if (this.plugin.state.data.cells.has(refs.mask)) {
            await this.plugin.build().delete(refs.mask).commit({ canUndo: false });
        }
    }
    async removePreviews() {
        for (const id of Array.from(this.previewRefs.keys()))
            await this.removePreview(id);
        // Preview nodes may also exist from an earlier manager instance on the same volume.
        const ref = this.state.targetVolumeRef;
        if (!ref)
            return;
        const leftovers = this.plugin.state.data.selectQ(q => q.ofTransformer(transformers_1.BodyMaskFromLabels, ref));
        if (leftovers.length === 0)
            return;
        const builder = this.plugin.build();
        for (const cell of leftovers)
            builder.delete(cell.transform.ref);
        await builder.commit({ canUndo: false });
    }
    // --- export ---
    /** Downloads one MRC mask per body (largest first), optionally bundled as a zip. */
    async exportMasks(options) {
        const volume = this.volume;
        const store = this.store;
        if (!volume || !store)
            return [];
        const baseName = (0, export_1.maskBaseName)(volume.label);
        return this.runBusy(mol_task_1.Task.create('Export body masks', ctx => (0, export_1.exportBodyMasks)(volume, store, this.state.defaults, this.thresholdAbs, { baseName, ...options }, ctx)));
    }
    dispose() {
        this.clearThresholdTimer();
        this.pendingThreshold = undefined;
        void this.removePreviews();
        super.dispose();
    }
}
exports.VolumeSegmentorManager = VolumeSegmentorManager;
/** True for state cells created by the body mask preview, so volume pickers can skip them. */
function isBodyMaskCell(cell) {
    return cell.transform.transformer === transformers_1.BodyMaskFromLabels;
}
