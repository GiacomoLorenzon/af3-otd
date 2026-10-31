"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrientationParticlesRepresentationProvider = exports.OrientationParticlesParams = exports.AxesParticlesParams = void 0;
exports.AxesParticlesVisual = AxesParticlesVisual;
exports.getOrientationParticlesParams = getOrientationParticlesParams;
exports.OrientationParticlesRepresentation = OrientationParticlesRepresentation;
const param_definition_1 = require("../../../mol-util/param-definition.js");
const color_1 = require("../../../mol-util/color/index.js");
const names_1 = require("../../../mol-util/color/names.js");
const uniform_1 = require("../../../mol-theme/size/uniform.js");
const lines_1 = require("../../../mol-geo/geometry/lines/lines.js");
const lines_builder_1 = require("../../../mol-geo/geometry/lines/lines-builder.js");
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const particle_list_1 = require("../../../mol-model/particles/particle-list.js");
const loci_1 = require("../../../mol-model/loci.js");
const int_1 = require("../../../mol-data/int.js");
const representation_1 = require("../../representation.js");
const representation_2 = require("../representation.js");
const visual_1 = require("../visual.js");
const vec3_1 = require("../../../mol-math/linear-algebra/3d/vec3.js");
const mat4_1 = require("../../../mol-math/linear-algebra/3d/mat4.js");
const quat_1 = require("../../../mol-math/linear-algebra/3d/quat.js");
// ---- Axes visual (3 orientation lines per particle, baked/non-instanced) -----
const AxisLengthOptions = { min: 0.1, max: 1000, step: 0.1 };
exports.AxesParticlesParams = {
    ...lines_1.Lines.Params,
    axisLength: param_definition_1.ParamDefinition.Numeric(10, AxisLengthOptions, { description: 'Length of the particle orientation axes.' }),
    xColor: param_definition_1.ParamDefinition.Color(names_1.ColorNames.red),
    yColor: param_definition_1.ParamDefinition.Color(names_1.ColorNames.green),
    zColor: param_definition_1.ParamDefinition.Color(names_1.ColorNames.blue),
};
function axisColorTheme(props) {
    const colors = [props.xColor, props.yColor, props.zColor];
    const theme = {
        factory: (() => theme),
        granularity: 'group',
        color: (location) => {
            const g = location.groupIndex;
            if (g !== undefined && g >= 0 && g < 3)
                return colors[g];
            return (0, color_1.Color)(0xCCCCCC);
        },
        props: {},
    };
    return theme;
}
const _m = (0, mat4_1.Mat4)();
const _q = (0, quat_1.Quat)();
const _pos = (0, vec3_1.Vec3)();
const _end = (0, vec3_1.Vec3)();
function createAxesGeometry(_ctx, particles, _theme, props, lines) {
    const { count, coordinates, rotations } = particles;
    const { axisLength } = props;
    const segmentCount = Math.max(1, count * 3);
    const builder = lines_builder_1.LinesBuilder.create(segmentCount, Math.max(1, Math.ceil(segmentCount / 10)), lines);
    for (let i = 0; i < count; ++i) {
        vec3_1.Vec3.fromArray(_pos, coordinates, i * 3);
        if (rotations) {
            const o = i * 4;
            quat_1.Quat.set(_q, rotations[o], rotations[o + 1], rotations[o + 2], rotations[o + 3]);
            mat4_1.Mat4.fromQuat(_m, _q);
        }
        else {
            mat4_1.Mat4.setIdentity(_m);
        }
        const basis = mat4_1.Mat4.extractBasis(_m);
        vec3_1.Vec3.scaleAndAdd(_end, _pos, basis.x, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 0);
        vec3_1.Vec3.scaleAndAdd(_end, _pos, basis.y, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 1);
        vec3_1.Vec3.scaleAndAdd(_end, _pos, basis.z, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 2);
    }
    const result = builder.getLines();
    result.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
    return result;
}
function createAxesLocationIterator(particles, _geometry) {
    const { count } = particles;
    const location = Object.assign(particle_list_1.Particle.Location(particles, 0), { groupIndex: 0 });
    return (0, location_iterator_1.LocationIterator)(count * 3, 1, 1, (groupIndex) => {
        location.index = Math.floor(groupIndex / 3);
        location.groupIndex = groupIndex % 3;
        return location;
    }, true /* nonInstanceable */);
}
function getAxesLoci(pickingId, particles, _props, id, _geometry) {
    const { objectId, groupId } = pickingId;
    if (id !== objectId)
        return loci_1.EmptyLoci;
    const particleIdx = Math.floor(groupId / 3);
    if (groupId < 0 || particleIdx >= particles.count)
        return loci_1.EmptyLoci;
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSingleton(particleIdx));
}
function eachAxesLoci(loci, particles, _props, apply, _geometry) {
    if (!particle_list_1.Particle.isLoci(loci))
        return false;
    if (particle_list_1.Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    let changed = false;
    int_1.OrderedSet.forEach(loci.indices, idx => {
        // Each particle maps to 3 consecutive group slots (one per axis).
        const start = idx * 3;
        if (apply(int_1.Interval.ofBounds(start, start + 3)))
            changed = true;
    });
    return changed;
}
function AxesParticlesVisual(materialId, _particles, _props, _webgl) {
    return (0, visual_1.ParticleVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.AxesParticlesParams),
        createGeometry: createAxesGeometry,
        createLocationIterator: createAxesLocationIterator,
        getLoci: getAxesLoci,
        eachLocation: eachAxesLoci,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps) => {
            // axis lines are baked from particle coordinates/rotations, so any new particle data requires rebuilding the geometry
            if (newParticles !== currentParticles || newProps.axisLength !== currentProps.axisLength) {
                state.createGeometry = true;
            }
            if (newProps.xColor !== currentProps.xColor ||
                newProps.yColor !== currentProps.yColor ||
                newProps.zColor !== currentProps.zColor) {
                state.updateColor = true;
            }
        },
        overrideTheme: (_theme, props) => ({
            color: axisColorTheme(props),
            size: (0, uniform_1.UniformSizeTheme)({}, { value: 1 }),
        }),
        geometryUtils: lines_1.Lines.Utils,
    }, materialId);
}
// ---- OrientationParticles representation ------------------------------------
function getAllLoci(particles) {
    const { count } = particles;
    if (count === 0)
        return loci_1.EmptyLoci;
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofBounds(0, count));
}
const OrientationParticlesVisualKinds = ['axes'];
const OrientationVisuals = {
    'axes': (ctx, getParams) => (0, representation_2.ParticleRepresentation)('Axes', ctx, getParams, AxesParticlesVisual, getAllLoci),
};
exports.OrientationParticlesParams = {
    ...exports.AxesParticlesParams,
    visuals: param_definition_1.ParamDefinition.MultiSelect(['axes'], param_definition_1.ParamDefinition.arrayToOptions(OrientationParticlesVisualKinds)),
};
function getOrientationParticlesParams(_ctx, data) {
    const hasRotations = !!data.rotations;
    return {
        ...exports.OrientationParticlesParams,
        visuals: param_definition_1.ParamDefinition.MultiSelect(hasRotations ? ['axes'] : [], param_definition_1.ParamDefinition.arrayToOptions(OrientationParticlesVisualKinds)),
    };
}
function OrientationParticlesRepresentation(ctx, getParams) {
    return representation_1.Representation.createMulti('Orientation Particles', ctx, getParams, representation_1.Representation.StateBuilder, OrientationVisuals);
}
exports.OrientationParticlesRepresentationProvider = (0, representation_2.ParticleRepresentationProvider)({
    name: 'orientation',
    label: 'Orientation',
    description: 'Displays particle orientation axes.',
    factory: OrientationParticlesRepresentation,
    getParams: getOrientationParticlesParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.OrientationParticlesParams),
    defaultColorTheme: { name: 'particle-index' },
    defaultSizeTheme: { name: 'particle-size' },
    isApplicable: (data) => data.count > 0 && !!data.rotations,
});
