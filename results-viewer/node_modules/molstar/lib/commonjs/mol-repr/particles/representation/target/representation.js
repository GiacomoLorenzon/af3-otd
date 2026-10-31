"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleTargetRepresentationProvider = exports.ParticleTargetRepresentationParams = void 0;
exports.ParticleTargetRepresentation = ParticleTargetRepresentation;
const param_definition_1 = require("../../../../mol-util/param-definition.js");
const representation_1 = require("../../../representation.js");
const particle_list_1 = require("../../../../mol-model/particles/particle-list.js");
const theme_1 = require("../../../../mol-theme/theme.js");
const render_object_1 = require("../../../../mol-gl/render-object.js");
const rxjs_1 = require("rxjs");
const mol_task_1 = require("../../../../mol-task/index.js");
const loci_1 = require("../../../../mol-model/loci.js");
const marker_action_1 = require("../../../../mol-util/marker-action.js");
const int_1 = require("../../../../mol-data/int.js");
const merged_1 = require("../../../merged.js");
const common_1 = require("./common.js");
Object.defineProperty(exports, "ParticleTargetRepresentationParams", { enumerable: true, get: function () { return common_1.ParticleTargetRepresentationParams; } });
function ParticleTargetRepresentation(ctx, getParams) {
    const { webgl } = ctx;
    const updated = new rxjs_1.Subject();
    const geometryState = new representation_1.Representation.GeometryState();
    const renderObjects = [];
    const _state = representation_1.Representation.createState();
    let _theme = theme_1.Theme.createEmpty();
    // shared across all target visuals of this representation so mergeable ones can actually be merged
    // (canMergeRenderObjects requires equal materialId; a per-visual id would never match)
    const materialId = (0, render_object_1.getNextMaterialId)();
    let version = 0;
    let _particles;
    let _params;
    let _props;
    // Map from targetId → TargetVisual; re-used across updates.
    const targetVisuals = new Map();
    let mergedByType = new Map();
    function createOrUpdate(props = {}, input) {
        if (input) {
            _particles = input;
            _params = getParams(ctx, _particles);
            if (!_props)
                _props = param_definition_1.ParamDefinition.getDefaultValues(_params);
        }
        // Quality-derived props are resolved per target (see `createParticleTargetPropsProvider`),
        // since each target has its own data and its own geometry params.
        Object.assign(_props, props);
        return mol_task_1.Task.create('ParticleTargetRepresentation', async (runtime) => {
            var _a;
            if (!_particles)
                return;
            const particles = _particles;
            const targets = (_a = particles.targetMapping) !== null && _a !== void 0 ? _a : new Map();
            // Grouping by target id is computed once per particle list and cached on it.
            const groups = (0, particle_list_1.getParticleTargetGroups)(particles);
            const targetProps = (0, common_1.createParticleTargetPropsProvider)(_props);
            const instanced = [];
            for (let g = 0; g < groups.targetIds.length; g++) {
                const targetId = groups.targetIds[g];
                const target = targets.get(targetId);
                // Particles without a target object are not shown here; use the spacefill representation for them.
                if (!target)
                    continue;
                const indices = groups.sets[g];
                if (int_1.OrderedSet.size(indices) === 0)
                    continue;
                instanced.push({ targetId, target, indices });
            }
            const presentTargets = new Set();
            const entries = [];
            for (const { targetId, target, indices } of instanced) {
                presentTargets.add(targetId);
                let visual = targetVisuals.get(targetId);
                if (!visual) {
                    visual = (0, common_1.createTargetVisual)(targetId, materialId, webgl);
                    targetVisuals.set(targetId, visual);
                }
                await visual.createOrUpdate({ webgl, runtime }, _theme, targetProps(target), particles, indices, target);
                if (visual.renderObject) {
                    // Render objects can be created here, so they need the current state applied.
                    applyState(visual.renderObject, _state);
                    entries.push({ visual, renderObject: visual.renderObject });
                    geometryState.add(visual.renderObject.id, visual.geometryVersion);
                }
            }
            // Remove visuals for targets no longer present.
            for (const [tid, visual] of targetVisuals) {
                if (!presentTargets.has(tid)) {
                    visual.destroy();
                    targetVisuals.delete(tid);
                }
            }
            updateRenderObjectList(entries);
            geometryState.snapshot();
            updated.next(version++);
        });
    }
    function updateRenderObjectList(entries) {
        mergedByType = (0, merged_1.mergeRenderObjectsByType)(entries, _props.renderMerged, mergedByType, renderObjects);
    }
    function applyState(renderObject, state) {
        if (state.visible !== undefined)
            renderObject.state.visible = state.visible;
        if (state.alphaFactor !== undefined)
            renderObject.state.alphaFactor = state.alphaFactor;
        if (state.pickable !== undefined)
            renderObject.state.pickable = state.pickable;
    }
    function setState(state) {
        representation_1.Representation.updateState(_state, state);
        // apply per visual, not per (possibly merged) renderObject: a merged render object only
        // aliases its first member's state, so looping renderObjects would miss the other members
        for (const visual of targetVisuals.values()) {
            if (visual.renderObject)
                applyState(visual.renderObject, state);
        }
    }
    function setTheme(theme) {
        _theme = theme;
    }
    function getMergedLoci(pickingId) {
        if (!_particles)
            return undefined;
        const particles = _particles;
        return (0, merged_1.pickMergedLoci)(mergedByType, pickingId, (visual, index, localInstanceId) => {
            const indices = visual.particleIndices;
            return (!indices || localInstanceId < 0 || localInstanceId >= int_1.OrderedSet.size(indices))
                ? loci_1.EmptyLoci
                : particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSingleton(int_1.OrderedSet.getAt(indices, localInstanceId)));
        });
    }
    function getLoci(pickingId) {
        if (!_particles)
            return loci_1.EmptyLoci;
        const mergedLoci = getMergedLoci(pickingId);
        if (mergedLoci !== undefined)
            return mergedLoci;
        const { objectId, instanceId } = pickingId;
        for (const visual of targetVisuals.values()) {
            if (visual.renderObject && visual.renderObject.id === objectId) {
                // instanceId is local to this target visual; map to global particle index
                const indices = visual.particleIndices;
                if (!indices || instanceId < 0 || instanceId >= int_1.OrderedSet.size(indices))
                    return loci_1.EmptyLoci;
                return particle_list_1.Particle.Loci(_particles, int_1.OrderedSet.ofSingleton(int_1.OrderedSet.getAt(indices, instanceId)));
            }
        }
        return loci_1.EmptyLoci;
    }
    function getAllLoci() {
        if (!_particles)
            return [];
        return [particle_list_1.Particle.Loci(_particles, int_1.OrderedSet.ofRange(0, _particles.count - 1))];
    }
    function eachLocation(cb) {
        if (!_particles)
            return;
        const particles = _particles;
        const loc = particle_list_1.Particle.Location(particles, 0);
        for (let i = 0; i < particles.count; i++) {
            loc.index = i;
            cb(loc, false);
        }
    }
    function mark(loci, action) {
        if (!_particles)
            return false;
        if (!marker_action_1.MarkerActions.is(_state.markerActions, action))
            return false;
        if (!(0, loci_1.isEveryLoci)(loci) && (!particle_list_1.Particle.isLoci(loci) || loci.particles !== _particles))
            return false;
        if (particle_list_1.Particle.isLoci(loci) && particle_list_1.Particle.lociSize(loci) === _particles.count) {
            // Change to `EveryLoci` to allow for downstream optimizations
            loci = loci_1.EveryLoci;
        }
        let changed = false;
        for (const visual of targetVisuals.values()) {
            changed = visual.mark(loci, action) || changed;
        }
        return changed;
    }
    function destroy() {
        for (const visual of targetVisuals.values()) {
            visual.destroy();
        }
        targetVisuals.clear();
        mergedByType.clear();
        renderObjects.length = 0;
    }
    return {
        label: 'Particle Target',
        get updated() { return updated; },
        get renderObjects() { return renderObjects; },
        get props() { return _props; },
        get params() { return _params; },
        get state() { return _state; },
        get theme() { return _theme; },
        get groupCount() {
            return renderObjects.reduce((sum, ro) => { var _a, _b; return sum + (((_b = (_a = ro.values.uGroupCount) === null || _a === void 0 ? void 0 : _a.ref) === null || _b === void 0 ? void 0 : _b.value) || 0); }, 0);
        },
        get geometryVersion() { return geometryState.version; },
        createOrUpdate,
        setState,
        setTheme,
        getLoci,
        getAllLoci,
        eachLocation,
        mark,
        destroy,
    };
}
function getParticleTargetParams(ctx, particles) {
    var _a;
    let params = common_1.ParticleTargetRepresentationParams;
    if ((_a = particles.targetMapping) === null || _a === void 0 ? void 0 : _a.size) {
        params = param_definition_1.ParamDefinition.clone(common_1.ParticleTargetRepresentationParams);
        let hasStructure = false;
        let hasVolume = false;
        let hasShape = false;
        for (const target of particles.targetMapping.values()) {
            if (target.kind === 'structure')
                hasStructure = true;
            if (target.kind === 'volume')
                hasVolume = true;
            if (target.kind === 'shape')
                hasShape = true;
        }
        if (!hasStructure)
            params.structure.isHidden = true;
        if (!hasVolume)
            params.volume.isHidden = true;
        if (!hasShape)
            params.shape.isHidden = true;
    }
    return params;
}
exports.ParticleTargetRepresentationProvider = {
    name: 'target',
    label: 'Target',
    description: 'Displays each particle as an instanced reference structure or shape.',
    factory: ParticleTargetRepresentation,
    getParams: getParticleTargetParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(common_1.ParticleTargetRepresentationParams),
    defaultColorTheme: { name: 'particle-entity' },
    defaultSizeTheme: { name: 'uniform', props: { value: 1.6 } },
    isApplicable: (data) => { var _a; return !!((_a = data.targetMapping) === null || _a === void 0 ? void 0 : _a.size); },
};
