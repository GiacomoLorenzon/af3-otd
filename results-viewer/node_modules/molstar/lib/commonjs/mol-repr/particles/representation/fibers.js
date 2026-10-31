"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FibersRepresentationProvider = exports.FibersParams = exports.FibersTubeMeshParams = exports.FibersLinesParams = void 0;
exports.FibersLinesVisual = FibersLinesVisual;
exports.FibersTubeMeshVisual = FibersTubeMeshVisual;
exports.getFibersParams = getFibersParams;
exports.FibersRepresentation = FibersRepresentation;
const param_definition_1 = require("../../../mol-util/param-definition.js");
const lines_1 = require("../../../mol-geo/geometry/lines/lines.js");
const lines_builder_1 = require("../../../mol-geo/geometry/lines/lines-builder.js");
const mesh_1 = require("../../../mol-geo/geometry/mesh/mesh.js");
const mesh_builder_1 = require("../../../mol-geo/geometry/mesh/mesh-builder.js");
const tube_1 = require("../../../mol-geo/geometry/mesh/builder/tube.js");
const linear_algebra_1 = require("../../../mol-math/linear-algebra.js");
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const particle_list_1 = require("../../../mol-model/particles/particle-list.js");
const loci_1 = require("../../../mol-model/loci.js");
const int_1 = require("../../../mol-data/int.js");
const base_1 = require("../../../mol-geo/geometry/base.js");
const representation_1 = require("../../representation.js");
const representation_2 = require("../representation.js");
const visual_1 = require("../visual.js");
const frenet_frames_1 = require("../../../mol-math/linear-algebra/3d/frenet-frames.js");
// avoiding namespace lookup improved performance in Chrome (Aug 2020)
const v3spline = linear_algebra_1.Vec3.spline;
const v3toArray = linear_algebra_1.Vec3.toArray;
const Tension = 0.5; // standard Catmull-Rom tension (matches StandardTension in polymer)
// ---- Shared helpers ---------------------------------------------------------
function fiberInterpolatedPointCount(particles, linearSegments) {
    const { fibers } = particles;
    if (!fibers)
        return 0;
    let count = 0;
    for (let f = 0; f < fibers.count; ++f) {
        const n = fibers.offsets[f + 1] - fibers.offsets[f];
        if (n >= 2)
            count += (n - 1) * linearSegments + 1;
    }
    return count;
}
function createFibersLocationIterator(particles, _geometry) {
    const { fibers } = particles;
    const groupCount = fibers ? fibers.count : 0;
    const location = particle_list_1.Particle.Location(particles, 0);
    return (0, location_iterator_1.LocationIterator)(groupCount, 1, 1, (groupIndex) => {
        if (fibers && groupIndex < fibers.count) {
            location.index = fibers.indices[fibers.offsets[groupIndex]];
        }
        return location;
    }, true /* nonInstanceable */);
}
function getFibersLoci(pickingId, particles, _props, id, _geometry) {
    const { objectId, groupId } = pickingId;
    if (id !== objectId)
        return loci_1.EmptyLoci;
    const { fibers } = particles;
    if (!fibers || groupId < 0 || groupId >= fibers.count)
        return loci_1.EmptyLoci;
    const start = fibers.offsets[groupId];
    const end = fibers.offsets[groupId + 1];
    const indices = [];
    for (let i = start; i < end; ++i) {
        indices.push(fibers.indices[i]);
    }
    indices.sort((a, b) => a - b);
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSortedArray(indices));
}
function eachFibers(loci, particles, _props, apply, _geometry) {
    if (!particle_list_1.Particle.isLoci(loci))
        return false;
    if (particle_list_1.Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    const { fibers } = particles;
    if (!fibers)
        return false;
    let changed = false;
    for (let f = 0; f < fibers.count; ++f) {
        const start = fibers.offsets[f];
        const end = fibers.offsets[f + 1];
        for (let i = start; i < end; ++i) {
            if (int_1.OrderedSet.has(loci.indices, fibers.indices[i])) {
                if (apply(int_1.Interval.ofSingleton(f)))
                    changed = true;
                break;
            }
        }
    }
    return changed;
}
function getAllFibersLoci(particles) {
    const { count, fibers } = particles;
    if (count === 0 || !fibers || fibers.count === 0)
        return loci_1.EmptyLoci;
    const fiberMask = (0, particle_list_1.getFiberParticleMask)(particles);
    if (!fiberMask)
        return loci_1.EmptyLoci;
    const indices = [];
    for (let i = 0; i < count; ++i) {
        if (fiberMask[i])
            indices.push(i);
    }
    if (indices.length === 0)
        return loci_1.EmptyLoci;
    return particle_list_1.Particle.Loci(particles, int_1.OrderedSet.ofSortedArray(indices));
}
// ---- Curve interpolation ----------------------------------------------------
const _p0 = (0, linear_algebra_1.Vec3)(), _p1 = (0, linear_algebra_1.Vec3)(), _p2 = (0, linear_algebra_1.Vec3)(), _p3 = (0, linear_algebra_1.Vec3)(), _pt = (0, linear_algebra_1.Vec3)();
/**
 * Build Catmull-Rom interpolated curve points for a single fiber (fStart..fEnd exclusive).
 * Output: (n-1)*linearSegments + 1 points written into `curvePoints` starting at `offset`.
 * Returns the number of points written.
 */
function buildFiberCurvePoints(particles, fStart, fEnd, linearSegments, curvePoints, offset) {
    const n = fEnd - fStart;
    const { coordinates, fibers } = particles;
    const positions = new Array(n);
    for (let k = 0; k < n; ++k) {
        const pIdx = fibers.indices[fStart + k];
        positions[k] = linear_algebra_1.Vec3.fromArray((0, linear_algebra_1.Vec3)(), coordinates, pIdx * 3);
    }
    let outIdx = offset;
    for (let k = 0; k < n - 1; ++k) {
        linear_algebra_1.Vec3.copy(_p1, positions[k]);
        linear_algebra_1.Vec3.copy(_p2, positions[k + 1]);
        linear_algebra_1.Vec3.copy(_p0, k > 0 ? positions[k - 1] : _p1);
        linear_algebra_1.Vec3.copy(_p3, k < n - 2 ? positions[k + 2] : _p2);
        for (let s = 0; s < linearSegments; ++s) {
            v3spline(_pt, _p0, _p1, _p2, _p3, s / linearSegments, Tension);
            v3toArray(_pt, curvePoints, outIdx * 3);
            ++outIdx;
        }
    }
    // Final particle position
    v3toArray(positions[n - 1], curvePoints, outIdx * 3);
    ++outIdx;
    return outIdx - offset;
}
/**
 * Build linearly interpolated size values (width/height) for a single fiber.
 * Written into `widthValues` and `heightValues` starting at `offset`.
 */
function buildFiberSizeValues(particles, fStart, fEnd, linearSegments, tubeSizeFactor, theme, widthValues, heightValues, offset) {
    const n = fEnd - fStart;
    const { fibers } = particles;
    const location = particle_list_1.Particle.Location(particles);
    const sizes = new Float32Array(n);
    for (let k = 0; k < n; ++k) {
        location.index = fibers.indices[fStart + k];
        sizes[k] = theme.size.size(location) * tubeSizeFactor;
    }
    let outIdx = offset;
    for (let k = 0; k < n - 1; ++k) {
        const s1 = sizes[k], s2 = sizes[k + 1];
        for (let s = 0; s < linearSegments; ++s) {
            const size = s1 + (s2 - s1) * (s / linearSegments);
            widthValues[outIdx] = size;
            heightValues[outIdx] = size;
            ++outIdx;
        }
    }
    widthValues[outIdx] = sizes[n - 1];
    heightValues[outIdx] = sizes[n - 1];
}
// ---- Lines visual -----------------------------------------------------------
exports.FibersLinesParams = {
    ...lines_1.Lines.Params,
    linearSegments: param_definition_1.ParamDefinition.Numeric(8, { min: 1, max: 48, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
    useLineStrips: param_definition_1.ParamDefinition.Boolean(true),
    sizeFactor: param_definition_1.ParamDefinition.Numeric(0.5, { min: 0, max: 10, step: 0.1 }),
    lineSizeAttenuation: param_definition_1.ParamDefinition.Boolean(true),
};
function createParticleFibersLines(_ctx, particles, _theme, props, lines) {
    const { fibers } = particles;
    const { linearSegments, useLineStrips } = props;
    const totalPoints = fiberInterpolatedPointCount(particles, linearSegments);
    if (useLineStrips) {
        const builder = lines_builder_1.StripLinesBuilder.create(Math.max(1, totalPoints), Math.max(1, Math.ceil(totalPoints / 10)), lines);
        if (fibers) {
            const fiberCurvePoints = new Float32Array(totalPoints * 3);
            let globalOffset = 0;
            for (let f = 0; f < fibers.count; ++f) {
                const fStart = fibers.offsets[f];
                const fEnd = fibers.offsets[f + 1];
                if (fEnd - fStart < 2)
                    continue;
                const nPoints = buildFiberCurvePoints(particles, fStart, fEnd, linearSegments, fiberCurvePoints, globalOffset);
                builder.start(f);
                for (let i = 0; i < nPoints; ++i) {
                    const oi = (globalOffset + i) * 3;
                    builder.add(fiberCurvePoints[oi], fiberCurvePoints[oi + 1], fiberCurvePoints[oi + 2]);
                }
                builder.end();
                globalOffset += nPoints;
            }
        }
        const result = builder.getLines();
        result.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
        return result;
    }
    else {
        const builder = lines_builder_1.LinesBuilder.create(Math.max(1, totalPoints), Math.max(1, Math.ceil(totalPoints / 10)), lines);
        const a = (0, linear_algebra_1.Vec3)(), b = (0, linear_algebra_1.Vec3)();
        if (fibers) {
            const fiberCurvePoints = new Float32Array(totalPoints * 3);
            let globalOffset = 0;
            for (let f = 0; f < fibers.count; ++f) {
                const fStart = fibers.offsets[f];
                const fEnd = fibers.offsets[f + 1];
                if (fEnd - fStart < 2)
                    continue;
                const nPoints = buildFiberCurvePoints(particles, fStart, fEnd, linearSegments, fiberCurvePoints, globalOffset);
                linear_algebra_1.Vec3.fromArray(a, fiberCurvePoints, globalOffset * 3);
                for (let i = 1; i < nPoints; ++i) {
                    linear_algebra_1.Vec3.fromArray(b, fiberCurvePoints, (globalOffset + i) * 3);
                    builder.addVec(a, b, f);
                    linear_algebra_1.Vec3.copy(a, b);
                }
                globalOffset += nPoints;
            }
        }
        const result = builder.getLines();
        result.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
        return result;
    }
}
function FibersLinesVisual(materialId, _particles, _props, _webgl) {
    return (0, visual_1.ParticleVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.FibersLinesParams),
        createGeometry: createParticleFibersLines,
        createLocationIterator: createFibersLocationIterator,
        getLoci: getFibersLoci,
        eachLocation: eachFibers,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps) => {
            // fiber curves are baked from particle coordinates, so any new particle data requires rebuilding the geometry
            if (newParticles !== currentParticles ||
                newProps.linearSegments !== currentProps.linearSegments ||
                newProps.useLineStrips !== currentProps.useLineStrips) {
                state.createGeometry = true;
            }
        },
        geometryUtils: lines_1.Lines.Utils,
    }, materialId);
}
// ---- Tube mesh visual -------------------------------------------------------
exports.FibersTubeMeshParams = {
    ...mesh_1.Mesh.Params,
    tubeSizeFactor: param_definition_1.ParamDefinition.Numeric(0.5, { min: 0, max: 10, step: 0.01 }),
    linearSegments: param_definition_1.ParamDefinition.Numeric(8, { min: 1, max: 48, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
    radialSegments: param_definition_1.ParamDefinition.Numeric(8, { min: 2, max: 56, step: 2 }, base_1.BaseGeometry.CustomQualityParamInfo),
};
function addFiberTube(builderState, particles, fStart, fEnd, fiberIndex, linearSegments, radialSegments, tubeSizeFactor, theme) {
    const n = fEnd - fStart;
    if (n < 2)
        return;
    const totalPoints = (n - 1) * linearSegments + 1;
    const curvePoints = new Float32Array(totalPoints * 3);
    const normalVectors = new Float32Array(totalPoints * 3);
    const binormalVectors = new Float32Array(totalPoints * 3);
    const widthValues = new Float32Array(totalPoints);
    const heightValues = new Float32Array(totalPoints);
    buildFiberCurvePoints(particles, fStart, fEnd, linearSegments, curvePoints, 0);
    buildFiberSizeValues(particles, fStart, fEnd, linearSegments, tubeSizeFactor, theme, widthValues, heightValues, 0);
    builderState.currentGroup = fiberIndex;
    (0, frenet_frames_1.computeFrenetFrames)(curvePoints, normalVectors, binormalVectors, totalPoints);
    (0, tube_1.addTube)(builderState, curvePoints, normalVectors, binormalVectors, totalPoints - 1, radialSegments, widthValues, heightValues, true, true, 'elliptical');
}
function createParticleFibersTubeMesh(_ctx, particles, theme, props, mesh) {
    const { fibers } = particles;
    const { tubeSizeFactor, linearSegments, radialSegments } = props;
    const totalPoints = fiberInterpolatedPointCount(particles, linearSegments);
    const vertexCount = Math.max(1, totalPoints * radialSegments * 2);
    const builderState = mesh_builder_1.MeshBuilder.createState(vertexCount, Math.ceil(vertexCount / 10), mesh);
    if (fibers) {
        for (let f = 0; f < fibers.count; ++f) {
            const fStart = fibers.offsets[f];
            const fEnd = fibers.offsets[f + 1];
            if (fEnd - fStart < 2)
                continue;
            addFiberTube(builderState, particles, fStart, fEnd, f, linearSegments, radialSegments, tubeSizeFactor, theme);
        }
    }
    const m = mesh_builder_1.MeshBuilder.getMesh(builderState);
    m.setBoundingSphere(particle_list_1.Particle.getBoundary(particles).sphere);
    return m;
}
function FibersTubeMeshVisual(materialId, _particles, _props, _webgl) {
    return (0, visual_1.ParticleVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.FibersTubeMeshParams),
        createGeometry: createParticleFibersTubeMesh,
        createLocationIterator: createFibersLocationIterator,
        getLoci: getFibersLoci,
        eachLocation: eachFibers,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps) => {
            // fiber tubes are baked from particle coordinates, so any new particle data requires rebuilding the geometry
            if (newParticles !== currentParticles ||
                newProps.tubeSizeFactor !== currentProps.tubeSizeFactor ||
                newProps.linearSegments !== currentProps.linearSegments ||
                newProps.radialSegments !== currentProps.radialSegments) {
                state.createGeometry = true;
            }
        },
        geometryUtils: mesh_1.Mesh.Utils,
    }, materialId);
}
// ---- Combined Fibers representation -----------------------------------------
const FibersVisuals = {
    'tube-mesh': (ctx, getParams) => (0, representation_2.ParticleRepresentation)('Fibers tube-mesh', ctx, getParams, FibersTubeMeshVisual, getAllFibersLoci),
    'lines': (ctx, getParams) => (0, representation_2.ParticleRepresentation)('Fibers lines', ctx, getParams, FibersLinesVisual, getAllFibersLoci),
};
exports.FibersParams = {
    ...exports.FibersLinesParams,
    ...exports.FibersTubeMeshParams,
    visuals: param_definition_1.ParamDefinition.MultiSelect(['tube-mesh'], param_definition_1.ParamDefinition.objectToOptions(FibersVisuals)),
};
function getFibersParams(_ctx, _particles) {
    return param_definition_1.ParamDefinition.clone(exports.FibersParams);
}
function FibersRepresentation(ctx, getParams) {
    return representation_1.Representation.createMulti('Fibers', ctx, getParams, representation_1.Representation.StateBuilder, FibersVisuals);
}
exports.FibersRepresentationProvider = (0, representation_2.ParticleRepresentationProvider)({
    name: 'fibers',
    label: 'Fibers',
    description: 'Displays particle fibers as lines or tubes.',
    factory: FibersRepresentation,
    getParams: getFibersParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.FibersParams),
    defaultColorTheme: { name: 'uniform' },
    defaultSizeTheme: { name: 'uniform' },
    isApplicable: (data) => data.count > 0 && !!data.fibers && data.fibers.count > 0,
});
