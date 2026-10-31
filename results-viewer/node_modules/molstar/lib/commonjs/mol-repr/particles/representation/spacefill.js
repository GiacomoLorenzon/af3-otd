"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpacefillParticlesRepresentationProvider = exports.SpacefillParticlesParamsGet = exports.SpacefillParticlesParams = void 0;
exports.SpacefillParticlesImpostorVisual = SpacefillParticlesImpostorVisual;
exports.SpacefillParticlesMeshVisual = SpacefillParticlesMeshVisual;
exports.SpacefillParticlesVisual = SpacefillParticlesVisual;
exports.SpacefillParticlesRepresentation = SpacefillParticlesRepresentation;
const param_definition_1 = require("../../../mol-util/param-definition.js");
const size_1 = require("../../../mol-theme/size.js");
const spheres_1 = require("../../../mol-geo/geometry/spheres/spheres.js");
const spheres_builder_1 = require("../../../mol-geo/geometry/spheres/spheres-builder.js");
const mesh_1 = require("../../../mol-geo/geometry/mesh/mesh.js");
const mesh_builder_1 = require("../../../mol-geo/geometry/mesh/mesh-builder.js");
const sphere_1 = require("../../../mol-geo/geometry/mesh/builder/sphere.js");
const sphere_2 = require("../../../mol-geo/primitive/sphere.js");
const vec3_1 = require("../../../mol-math/linear-algebra/3d/vec3.js");
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const particle_list_1 = require("../../../mol-model/particles/particle-list.js");
const loci_1 = require("../../../mol-model/loci.js");
const int_1 = require("../../../mol-data/int.js");
const base_1 = require("../../../mol-geo/geometry/base.js");
const representation_1 = require("../../representation.js");
const representation_2 = require("../representation.js");
const visual_1 = require("../visual.js");
// ---- Params -----------------------------------------------------------------
exports.SpacefillParticlesParams = {
    ...spheres_1.Spheres.Params,
    ...mesh_1.Mesh.Params,
    solidInterior: param_definition_1.ParamDefinition.Boolean(true, base_1.BaseGeometry.ShadingCategory),
    tryUseImpostor: param_definition_1.ParamDefinition.Boolean(true),
    detail: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 3, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
    excludeFibers: param_definition_1.ParamDefinition.Boolean(true, { description: 'Do not show fiber particles (e.g. shown separately by the Fibers representation).' }),
    excludeTargets: param_definition_1.ParamDefinition.Boolean(false, { description: 'Do not show particles that have a reference object (e.g. shown separately by the Target representation).' }),
};
/** Marks particles that are excluded from the spacefill spheres. */
function getExcludedParticleMask(particles, props) {
    const fiberMask = props.excludeFibers ? (0, particle_list_1.getFiberParticleMask)(particles) : undefined;
    const targetMapping = props.excludeTargets ? particles.targetMapping : undefined;
    if (!targetMapping || targetMapping.size === 0)
        return fiberMask;
    const { count, targets } = particles;
    // note: `fiberMask` is cached on the particle list and must not be mutated
    const mask = fiberMask ? new Uint8Array(fiberMask) : new Uint8Array(count);
    for (let i = 0; i < count; ++i) {
        if (targetMapping.has(targets[i]))
            mask[i] = 1;
    }
    return mask;
}
// ---- Impostor visual --------------------------------------------------------
function createSpacefillSphereImpostor(_ctx, particles, _theme, props, spheres) {
    const { count, coordinates } = particles;
    const excludedMask = getExcludedParticleMask(particles, props);
    const builder = spheres_builder_1.SpheresBuilder.create(Math.max(1, count), Math.max(1, Math.ceil(count / 10)), spheres);
    for (let i = 0; i < count; ++i) {
        if (excludedMask && excludedMask[i])
            continue;
        const o = i * 3;
        builder.add(coordinates[o], coordinates[o + 1], coordinates[o + 2], i);
    }
    const result = builder.getSpheres();
    result.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
    return result;
}
function SpacefillParticlesImpostorVisual(materialId) {
    return (0, visual_1.ParticleVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.SpacefillParticlesParams),
        createGeometry: createSpacefillSphereImpostor,
        createLocationIterator: createSpacefillLocationIterator,
        getLoci: getSpacefillLoci,
        eachLocation: eachSpacefillLoci,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps) => {
            // sphere positions are baked from particle coordinates, so any new particle data requires rebuilding the geometry
            if (newParticles !== currentParticles)
                state.createGeometry = true;
            if (newProps.excludeFibers !== currentProps.excludeFibers)
                state.createGeometry = true;
            if (newProps.excludeTargets !== currentProps.excludeTargets)
                state.createGeometry = true;
        },
        geometryUtils: spheres_1.Spheres.Utils,
        mustRecreate: (_key, props, webgl) => {
            return !props.tryUseImpostor || !webgl;
        },
    }, materialId);
}
// ---- Mesh visual ------------------------------------------------------------
function createSpacefillSphereMesh(_ctx, particles, theme, props, mesh) {
    const { count, coordinates } = particles;
    const { detail } = props;
    const excludedMask = getExcludedParticleMask(particles, props);
    const perSphereVertexCount = (0, sphere_2.sphereVertexCount)(detail);
    const vertexCount = Math.max(1, perSphereVertexCount * count);
    const builderState = mesh_builder_1.MeshBuilder.createState(vertexCount, Math.ceil(vertexCount / 10), mesh);
    const location = particle_list_1.Particle.Location(particles);
    const center = (0, vec3_1.Vec3)();
    for (let i = 0; i < count; ++i) {
        if (excludedMask && excludedMask[i])
            continue;
        location.index = i;
        const radius = theme.size.size(location);
        vec3_1.Vec3.fromArray(center, coordinates, i * 3);
        builderState.currentGroup = i;
        (0, sphere_1.addSphere)(builderState, center, radius, detail);
    }
    const m = mesh_builder_1.MeshBuilder.getMesh(builderState);
    m.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
    return m;
}
function SpacefillParticlesMeshVisual(materialId) {
    return (0, visual_1.ParticleVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.SpacefillParticlesParams),
        createGeometry: createSpacefillSphereMesh,
        createLocationIterator: createSpacefillLocationIterator,
        getLoci: getSpacefillLoci,
        eachLocation: eachSpacefillLoci,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps, newTheme, currentTheme) => {
            // sphere positions and radii are baked from particle coordinates/theme, so any new particle data or size theme change requires rebuilding the geometry
            if (newParticles !== currentParticles ||
                newProps.detail !== currentProps.detail ||
                newProps.excludeFibers !== currentProps.excludeFibers ||
                newProps.excludeTargets !== currentProps.excludeTargets ||
                !size_1.SizeTheme.areEqual(newTheme.size, currentTheme.size)) {
                state.createGeometry = true;
            }
        },
        geometryUtils: mesh_1.Mesh.Utils,
        mustRecreate: (_key, props, webgl) => {
            return props.tryUseImpostor && !!webgl;
        },
    }, materialId);
}
/** Dispatch: returns an impostor visual when WebGL + required extensions are available, mesh otherwise. */
function SpacefillParticlesVisual(materialId, _particles, props, webgl) {
    return props.tryUseImpostor && webgl && webgl.extensions.fragDepth && webgl.extensions.textureFloat
        ? SpacefillParticlesImpostorVisual(materialId)
        : SpacefillParticlesMeshVisual(materialId);
}
// ---- Shared helpers ---------------------------------------------------------
function createSpacefillLocationIterator(particles, _geometry) {
    const { count } = particles;
    const location = particle_list_1.Particle.Location(particles, 0);
    return (0, location_iterator_1.LocationIterator)(count, 1, 1, (groupIndex) => {
        location.index = groupIndex;
        return location;
    }, true /* nonInstanceable */);
}
function getSpacefillLoci(pickingId, particles, _props, id, _geometry) {
    const { objectId, groupId } = pickingId;
    if (id !== objectId)
        return loci_1.EmptyLoci;
    if (groupId < 0 || groupId >= particles.count)
        return loci_1.EmptyLoci;
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSingleton(groupId));
}
function eachSpacefillLoci(loci, particles, _props, apply, _geometry) {
    if (!particle_list_1.Particle.isLoci(loci))
        return false;
    if (particle_list_1.Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    let changed = false;
    int_1.OrderedSet.forEach(loci.indices, idx => {
        if (apply(int_1.Interval.ofSingleton(idx)))
            changed = true;
    });
    return changed;
}
// ---- Representation ---------------------------------------------------------
const SpacefillVisuals = {
    'spacefill': (ctx, getParams) => (0, representation_2.ParticleRepresentation)('Spacefill', ctx, getParams, SpacefillParticlesVisual, getAllLoci),
};
function getAllLoci(particles, props) {
    const { count } = particles;
    if (count === 0)
        return loci_1.EmptyLoci;
    const excludedMask = getExcludedParticleMask(particles, props);
    if (!excludedMask)
        return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofBounds(0, count));
    const indices = [];
    for (let i = 0; i < count; ++i) {
        if (!excludedMask[i])
            indices.push(i);
    }
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSortedArray(indices));
}
const SpacefillParticlesParamsGet = (_ctx, _data) => exports.SpacefillParticlesParams;
exports.SpacefillParticlesParamsGet = SpacefillParticlesParamsGet;
function SpacefillParticlesRepresentation(ctx, getParams) {
    return representation_1.Representation.createMulti('Spacefill Particles', ctx, getParams, representation_1.Representation.StateBuilder, SpacefillVisuals);
}
exports.SpacefillParticlesRepresentationProvider = (0, representation_2.ParticleRepresentationProvider)({
    name: 'spacefill',
    label: 'Spacefill',
    description: 'Displays particles as spacefill spheres.',
    factory: SpacefillParticlesRepresentation,
    getParams: exports.SpacefillParticlesParamsGet,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.SpacefillParticlesParams),
    defaultColorTheme: { name: 'particle-index' },
    defaultSizeTheme: { name: 'particle-size' },
    isApplicable: (data) => data.count > 0,
});
