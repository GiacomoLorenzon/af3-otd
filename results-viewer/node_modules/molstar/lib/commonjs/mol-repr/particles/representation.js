"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleRepresentationProvider = ParticleRepresentationProvider;
exports.ParticleRepresentation = ParticleRepresentation;
const param_definition_1 = require("../../mol-util/param-definition.js");
const theme_1 = require("../../mol-theme/theme.js");
const render_object_1 = require("../../mol-gl/render-object.js");
const loci_1 = require("../../mol-model/loci.js");
const util_1 = require("../util.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const representation_1 = require("../representation.js");
const rxjs_1 = require("rxjs");
const mol_task_1 = require("../../mol-task/index.js");
function ParticleRepresentationProvider(p) { return p; }
//
function ParticleRepresentation(label, ctx, getParams, visualCtor, getLoci) {
    let version = 0;
    const { webgl } = ctx;
    const updated = new rxjs_1.Subject();
    const geometryState = new representation_1.Representation.GeometryState();
    const materialId = (0, render_object_1.getNextMaterialId)();
    const renderObjects = [];
    const _state = representation_1.Representation.createState();
    let _theme = theme_1.Theme.createEmpty();
    let visual;
    let _particles;
    let _params;
    let _props;
    function setVisualState(state) {
        if (!visual)
            return;
        if (state.visible !== undefined)
            visual.setVisibility(state.visible);
        if (state.alphaFactor !== undefined)
            visual.setAlphaFactor(state.alphaFactor);
        if (state.pickable !== undefined)
            visual.setPickable(state.pickable);
        if (state.colorOnly !== undefined)
            visual.setColorOnly(state.colorOnly);
        if (state.overpaint !== undefined)
            visual.setOverpaint(state.overpaint);
        if (state.transparency !== undefined)
            visual.setTransparency(state.transparency);
        if (state.emissive !== undefined)
            visual.setEmissive(state.emissive);
        if (state.substance !== undefined)
            visual.setSubstance(state.substance);
        if (state.clipping !== undefined)
            visual.setClipping(state.clipping);
        if (state.wiggle !== undefined)
            visual.setWiggle(state.wiggle);
        if (state.transform !== undefined)
            visual.setTransform(state.transform);
        if (state.themeStrength !== undefined)
            visual.setThemeStrength(state.themeStrength);
    }
    function createOrUpdate(props = {}, particles) {
        if (particles && particles !== _particles) {
            _params = getParams(ctx, particles);
            _particles = particles;
            if (!_props)
                _props = param_definition_1.ParamDefinition.getDefaultValues(_params);
        }
        const qualityProps = (0, util_1.getQualityProps)(Object.assign({}, _props, props), _particles);
        Object.assign(_props, props, qualityProps);
        return mol_task_1.Task.create(`Creating or updating '${label}' representation`, async (runtime) => {
            var _a;
            if (!visual) {
                visual = visualCtor(materialId, _particles, _props, webgl);
            }
            else if ((_a = visual.mustRecreate) === null || _a === void 0 ? void 0 : _a.call(visual, { particles: _particles }, _props, webgl)) {
                visual.destroy();
                visual = visualCtor(materialId, _particles, _props, webgl);
            }
            await visual.createOrUpdate({ webgl, runtime }, _theme, _props, { particles: _particles });
            renderObjects.length = 0;
            if (visual.renderObject) {
                renderObjects.push(visual.renderObject);
                geometryState.add(visual.renderObject.id, visual.geometryVersion);
            }
            geometryState.snapshot();
            updated.next(version++);
        });
    }
    function setState(state) {
        const newState = {};
        if (state.visible !== undefined)
            newState.visible = state.visible;
        if (state.alphaFactor !== undefined)
            newState.alphaFactor = state.alphaFactor;
        if (state.pickable !== undefined)
            newState.pickable = state.pickable;
        if (state.colorOnly !== undefined)
            newState.colorOnly = state.colorOnly;
        if (state.overpaint !== undefined)
            newState.overpaint = state.overpaint;
        if (state.transparency !== undefined)
            newState.transparency = state.transparency;
        if (state.emissive !== undefined)
            newState.emissive = state.emissive;
        if (state.substance !== undefined)
            newState.substance = state.substance;
        if (state.clipping !== undefined)
            newState.clipping = state.clipping;
        if (state.wiggle !== undefined)
            newState.wiggle = state.wiggle;
        if (state.themeStrength !== undefined)
            newState.themeStrength = state.themeStrength;
        if (state.transform !== undefined && !linear_algebra_1.Mat4.areEqual(state.transform, _state.transform, linear_algebra_1.EPSILON)) {
            newState.transform = state.transform;
        }
        if (state.syncManually !== undefined)
            newState.syncManually = state.syncManually;
        if (state.markerActions !== undefined)
            newState.markerActions = state.markerActions;
        setVisualState(newState);
        representation_1.Representation.updateState(_state, state);
    }
    function setTheme(theme) {
        _theme = theme;
    }
    function destroy() {
        visual === null || visual === void 0 ? void 0 : visual.destroy();
        visual = undefined;
        renderObjects.length = 0;
    }
    return {
        label,
        updated,
        get groupCount() { var _a; return (_a = visual === null || visual === void 0 ? void 0 : visual.groupCount) !== null && _a !== void 0 ? _a : 0; },
        renderObjects,
        get geometryVersion() { return geometryState.version; },
        get props() { return _props; },
        get params() { return _params; },
        get state() { return _state; },
        get theme() { return _theme; },
        createOrUpdate,
        setState,
        setTheme,
        getLoci: (pickingId) => {
            var _a;
            return (_a = visual === null || visual === void 0 ? void 0 : visual.getLoci(pickingId)) !== null && _a !== void 0 ? _a : loci_1.EmptyLoci;
        },
        getAllLoci: () => {
            if (!_particles)
                return [];
            return [getLoci(_particles, _props)];
        },
        eachLocation: (cb) => {
            visual === null || visual === void 0 ? void 0 : visual.eachLocation(cb);
        },
        mark: (loci, action) => {
            var _a;
            return (_a = visual === null || visual === void 0 ? void 0 : visual.mark(loci, action)) !== null && _a !== void 0 ? _a : false;
        },
        destroy,
    };
}
