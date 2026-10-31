"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Particle = exports.ParticleTarget = void 0;
exports.getParticleTransforms = getParticleTransforms;
exports.getParticleTargetGroups = getParticleTargetGroups;
exports.getFiberParticleMask = getFiberParticleMask;
const int_1 = require("../../mol-data/int.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const geometry_1 = require("../../mol-math/geometry.js");
const boundary_helper_1 = require("../../mol-math/geometry/boundary-helper.js");
const custom_property_1 = require("../custom-property.js");
const transform_data_1 = require("../../mol-geo/geometry/transform-data.js");
var ParticleTarget;
(function (ParticleTarget) {
    function data(target) {
        switch (target.kind) {
            case 'structure': return target.structure;
            case 'shape': return target.shape;
            case 'volume': return target.volume;
        }
    }
    ParticleTarget.data = data;
})(ParticleTarget || (exports.ParticleTarget = ParticleTarget = {}));
const ParticleTransformsDescriptor = (0, custom_property_1.CustomPropertyDescriptor)({ name: 'particle-transforms' });
/**
 * Per-particle transforms as a flat array, 16 consecutive floats (column-major mat4) per
 * particle. Computed once and cached on the `ParticleList`.
 */
function getParticleTransforms(data) {
    let cached = data._propertyData[ParticleTransformsDescriptor.name];
    if (!cached) {
        const particleCount = data.count;
        const transformArray = new Float32Array(particleCount * 16);
        const { rotations, coordinates } = data;
        let hasRotations = false;
        if (rotations) {
            for (let i = 0; i < particleCount; ++i) {
                const o = i * 4;
                if (rotations[o + 0] !== 0 || rotations[o + 1] !== 0 || rotations[o + 2] !== 0 || rotations[o + 3] !== 1) {
                    hasRotations = true;
                    break;
                }
            }
        }
        if (rotations && hasRotations) {
            // quat → mat4 (see Mat4.fromQuat) written directly into the output
            // to avoid a temporary matrix and a 16-element copy per particle;
            // pads are already zero
            for (let i = 0; i < particleCount; ++i) {
                const cOffset = i * 3;
                const qOffset = i * 4;
                const o = i * 16;
                const x = rotations[qOffset + 0], y = rotations[qOffset + 1], z = rotations[qOffset + 2], w = rotations[qOffset + 3];
                const x2 = x + x, y2 = y + y, z2 = z + z;
                const xx = x * x2, yx = y * x2, yy = y * y2;
                const zx = z * x2, zy = z * y2, zz = z * z2;
                const wx = w * x2, wy = w * y2, wz = w * z2;
                transformArray[o + 0] = 1 - yy - zz;
                transformArray[o + 1] = yx + wz;
                transformArray[o + 2] = zx - wy;
                transformArray[o + 4] = yx - wz;
                transformArray[o + 5] = 1 - xx - zz;
                transformArray[o + 6] = zy + wx;
                transformArray[o + 8] = zx + wy;
                transformArray[o + 9] = zy - wx;
                transformArray[o + 10] = 1 - xx - yy;
                transformArray[o + 12] = coordinates[cOffset + 0];
                transformArray[o + 13] = coordinates[cOffset + 1];
                transformArray[o + 14] = coordinates[cOffset + 2];
                transformArray[o + 15] = 1;
            }
        }
        else {
            (0, transform_data_1.fillIdentityTransform)(transformArray, particleCount);
            for (let i = 0; i < particleCount; ++i) {
                const cOffset = i * 3;
                transformArray[i * 16 + 12] = coordinates[cOffset + 0];
                transformArray[i * 16 + 13] = coordinates[cOffset + 1];
                transformArray[i * 16 + 14] = coordinates[cOffset + 2];
            }
        }
        data.customProperties.add(ParticleTransformsDescriptor);
        data._propertyData[ParticleTransformsDescriptor.name] = transformArray;
        cached = transformArray;
    }
    return cached;
}
const ParticleTargetGroupsDescriptor = (0, custom_property_1.CustomPropertyDescriptor)({ name: 'particle-target-groups' });
/**
 * Group the particles by target id. Computed once and cached on the `ParticleList`.
 *
 * When `targets` is already non-decreasing - the usual case, since formats emit particles
 * grouped by target - each group is a contiguous range and is returned as an `Interval`,
 * which needs no per-group storage and makes `OrderedSet.getAt`/`indexOf` arithmetic rather
 * than a binary search. Otherwise the groups are built with a counting sort.
 */
function getParticleTargetGroups(data) {
    if (!data._propertyData[ParticleTargetGroupsDescriptor.name]) {
        data.customProperties.add(ParticleTargetGroupsDescriptor);
        data._propertyData[ParticleTargetGroupsDescriptor.name] = computeParticleTargetGroups(data);
    }
    return data._propertyData[ParticleTargetGroupsDescriptor.name];
}
function computeParticleTargetGroups(data) {
    const { targets, count } = data;
    const groupOfTarget = new Map();
    if (count === 0) {
        return { targetIds: new Int32Array(0), sets: [], groupOfTarget };
    }
    let sorted = true;
    let minId = targets[0];
    let maxId = targets[0];
    let runCount = 1;
    for (let i = 1; i < count; ++i) {
        const t = targets[i];
        const p = targets[i - 1];
        if (t < p)
            sorted = false;
        if (t !== p)
            runCount += 1;
        if (t < minId)
            minId = t;
        if (t > maxId)
            maxId = t;
    }
    if (sorted) {
        // runs of equal ids are the distinct ids and are already ascending
        const targetIds = new Int32Array(runCount);
        const sets = new Array(runCount);
        let g = 0;
        let start = 0;
        for (let i = 1; i <= count; ++i) {
            if (i === count || targets[i] !== targets[start]) {
                targetIds[g] = targets[start];
                sets[g] = int_1.OrderedSet.ofBounds(start, i);
                groupOfTarget.set(targets[start], g);
                g += 1;
                start = i;
            }
        }
        return { targetIds, sets, groupOfTarget };
    }
    // Counting sort keyed on the target id, offset so that negative ids are handled too.
    let targetIds;
    const span = maxId - minId + 1;
    const useHistogram = span <= 4 * count + 1024;
    if (useHistogram) {
        const histogram = new Int32Array(span);
        for (let i = 0; i < count; ++i)
            histogram[targets[i] - minId] += 1;
        let distinctCount = 0;
        for (let s = 0; s < span; ++s) {
            if (histogram[s] !== 0)
                distinctCount += 1;
        }
        targetIds = new Int32Array(distinctCount);
        let g = 0;
        for (let s = 0; s < span; ++s) {
            if (histogram[s] !== 0) {
                targetIds[g] = s + minId;
                groupOfTarget.set(s + minId, g);
                g += 1;
            }
        }
    }
    else {
        const distinct = new Set();
        for (let i = 0; i < count; ++i)
            distinct.add(targets[i]);
        const ids = Array.from(distinct).sort((a, b) => a - b);
        targetIds = new Int32Array(ids.length);
        for (let g = 0; g < ids.length; ++g) {
            targetIds[g] = ids[g];
            groupOfTarget.set(ids[g], g);
        }
    }
    const groupCount = targetIds.length;
    const sets = new Array(groupCount);
    const offsets = new Int32Array(groupCount + 1);
    for (let i = 0; i < count; ++i)
        offsets[groupOfTarget.get(targets[i]) + 1] += 1;
    for (let g = 0; g < groupCount; ++g)
        offsets[g + 1] += offsets[g];
    const indices = new Int32Array(count);
    const cursor = Int32Array.from(offsets.subarray(0, groupCount));
    for (let i = 0; i < count; ++i) {
        const g = groupOfTarget.get(targets[i]);
        indices[cursor[g]] = i;
        cursor[g] += 1;
    }
    for (let g = 0; g < groupCount; ++g) {
        sets[g] = int_1.OrderedSet.ofSortedArray(indices.subarray(offsets[g], offsets[g + 1]));
    }
    return { targetIds, sets, groupOfTarget };
}
const FiberParticleMaskDescriptor = (0, custom_property_1.CustomPropertyDescriptor)({ name: 'particle-fiber-mask' });
/**
 * Per-particle mask (length = `count`) marking fiber particles, i.e. particles referenced
 * by `fibers.indices`. Returns `undefined` if the particle list has no `fibers` data.
 * Computed once and cached on the `ParticleList`.
 */
function getFiberParticleMask(data) {
    const { fibers } = data;
    if (!fibers)
        return undefined;
    if (!data._propertyData[FiberParticleMaskDescriptor.name]) {
        const mask = new Uint8Array(data.count);
        const { offsets, indices } = fibers;
        for (let f = 0; f < fibers.count; ++f) {
            const start = offsets[f];
            const end = offsets[f + 1];
            for (let i = start + 0; i < end; ++i) {
                mask[indices[i]] = 1;
            }
        }
        data.customProperties.add(FiberParticleMaskDescriptor);
        data._propertyData[FiberParticleMaskDescriptor.name] = mask;
    }
    return data._propertyData[FiberParticleMaskDescriptor.name];
}
var Particle;
(function (Particle) {
    function is(x) {
        return (typeof (x === null || x === void 0 ? void 0 : x.count) === 'number' &&
            (x === null || x === void 0 ? void 0 : x.keys) instanceof Int32Array &&
            (x === null || x === void 0 ? void 0 : x.targets) instanceof Int32Array &&
            (x === null || x === void 0 ? void 0 : x.coordinates) instanceof Float32Array &&
            !!(x === null || x === void 0 ? void 0 : x.sourceData) &&
            !!(x === null || x === void 0 ? void 0 : x.customProperties) &&
            !!(x === null || x === void 0 ? void 0 : x._propertyData));
    }
    Particle.is = is;
    function Location(particles, index = 0) {
        return { kind: 'particle-location', particles: particles, index };
    }
    Particle.Location = Location;
    function isLocation(x) {
        return !!x && x.kind === 'particle-location';
    }
    Particle.isLocation = isLocation;
    /** Write the particle's position into `out`. */
    function position(out, location) {
        const i = location.index * 3;
        const { coordinates } = location.particles;
        return linear_algebra_1.Vec3.set(out, coordinates[i], coordinates[i + 1], coordinates[i + 2]);
    }
    Particle.position = position;
    function Loci(particles, indices) {
        return { kind: 'particle-loci', particles, indices };
    }
    Particle.Loci = Loci;
    function isLoci(x) {
        return !!x && x.kind === 'particle-loci';
    }
    Particle.isLoci = isLoci;
    function areLociEqual(a, b) {
        return a.particles === b.particles && int_1.OrderedSet.areEqual(a.indices, b.indices);
    }
    Particle.areLociEqual = areLociEqual;
    function isLociEmpty(loci) {
        return int_1.OrderedSet.isEmpty(loci.indices);
    }
    Particle.isLociEmpty = isLociEmpty;
    function lociSize(loci) {
        return int_1.OrderedSet.size(loci.indices);
    }
    Particle.lociSize = lociSize;
    /** Remap a loci to a new `ParticleList`; indices outside the new range are dropped. */
    function remapLoci(loci, particles) {
        if (loci.particles === particles)
            return loci;
        const { count } = particles;
        if (count === 0)
            return Loci(particles, int_1.OrderedSet.Empty);
        const filtered = [];
        int_1.OrderedSet.forEach(loci.indices, v => { if (v < count)
            filtered.push(v); });
        return Loci(particles, int_1.OrderedSet.ofSortedArray(filtered));
    }
    Particle.remapLoci = remapLoci;
    const boundaryHelperCoarse = new boundary_helper_1.BoundaryHelper('14');
    const boundaryHelperFine = new boundary_helper_1.BoundaryHelper('98');
    function getBoundaryHelper(count) {
        return count > 10000 ? boundaryHelperCoarse : boundaryHelperFine;
    }
    const _tmpPos = (0, linear_algebra_1.Vec3)();
    function getBoundingSphere(loci, boundingSphere) {
        const { particles, indices } = loci;
        const { coordinates, radii } = particles;
        if (isLociEmpty(loci)) {
            return boundingSphere ? geometry_1.Sphere3D.setZero(boundingSphere) : (0, geometry_1.Sphere3D)();
        }
        else if (lociSize(loci) === particles.count) {
            const sphere = getBoundary(particles).sphere;
            return boundingSphere ? geometry_1.Sphere3D.copy(sphere, boundingSphere) : sphere;
        }
        const boundaryHelper = getBoundaryHelper(int_1.OrderedSet.size(indices));
        boundaryHelper.reset();
        if (radii) {
            int_1.OrderedSet.forEach(indices, v => {
                const i = v * 3;
                linear_algebra_1.Vec3.set(_tmpPos, coordinates[i], coordinates[i + 1], coordinates[i + 2]);
                boundaryHelper.includePositionRadius(_tmpPos, radii[v]);
            });
            boundaryHelper.finishedIncludeStep();
            int_1.OrderedSet.forEach(indices, v => {
                const i = v * 3;
                linear_algebra_1.Vec3.set(_tmpPos, coordinates[i], coordinates[i + 1], coordinates[i + 2]);
                boundaryHelper.radiusPositionRadius(_tmpPos, radii[v]);
            });
        }
        else {
            int_1.OrderedSet.forEach(indices, v => {
                const i = v * 3;
                linear_algebra_1.Vec3.set(_tmpPos, coordinates[i], coordinates[i + 1], coordinates[i + 2]);
                boundaryHelper.includePosition(_tmpPos);
            });
            boundaryHelper.finishedIncludeStep();
            int_1.OrderedSet.forEach(indices, v => {
                const i = v * 3;
                linear_algebra_1.Vec3.set(_tmpPos, coordinates[i], coordinates[i + 1], coordinates[i + 2]);
                boundaryHelper.radiusPosition(_tmpPos);
            });
        }
        return boundaryHelper.getSphere(boundingSphere);
    }
    Particle.getBoundingSphere = getBoundingSphere;
    function getLabel(loci) {
        const size = int_1.OrderedSet.size(loci.indices);
        if (size === 0)
            return 'None';
        if (size === 1) {
            const index = int_1.OrderedSet.start(loci.indices);
            return loci.particles.getParticleLabel(index);
        }
        return `${size} Particles`;
    }
    Particle.getLabel = getLabel;
    /** Return a copy of `particles` with the given per-target reference objects attached. */
    function withTargets(particles, targetMapping) {
        return { ...particles, targetMapping };
    }
    Particle.withTargets = withTargets;
    Particle.BoundaryDescriptor = (0, custom_property_1.CustomPropertyDescriptor)({ name: 'particle-boundary' });
    function setBoundary(particles, boundary) {
        particles.customProperties.add(Particle.BoundaryDescriptor);
        particles._propertyData[Particle.BoundaryDescriptor.name] = boundary;
    }
    Particle.setBoundary = setBoundary;
    function getBoundary(particles) {
        if (!particles._propertyData[Particle.BoundaryDescriptor.name]) {
            // Compute boundary from particle positions and radii, and store it in the particle list for later retrieval.
            // loop over positions and radii to compute the boundary
            const { count, coordinates, radii } = particles;
            const boundaryHelper = getBoundaryHelper(count);
            boundaryHelper.reset();
            if (radii) {
                for (let i = 0; i < count; i++) {
                    const cOffset = i * 3;
                    linear_algebra_1.Vec3.set(_tmpPos, coordinates[cOffset], coordinates[cOffset + 1], coordinates[cOffset + 2]);
                    boundaryHelper.includePositionRadius(_tmpPos, radii[i]);
                }
                boundaryHelper.finishedIncludeStep();
                for (let i = 0; i < count; i++) {
                    const cOffset = i * 3;
                    linear_algebra_1.Vec3.set(_tmpPos, coordinates[cOffset], coordinates[cOffset + 1], coordinates[cOffset + 2]);
                    boundaryHelper.radiusPositionRadius(_tmpPos, radii[i]);
                }
            }
            else {
                for (let i = 0; i < count; i++) {
                    const cOffset = i * 3;
                    linear_algebra_1.Vec3.set(_tmpPos, coordinates[cOffset], coordinates[cOffset + 1], coordinates[cOffset + 2]);
                    boundaryHelper.includePosition(_tmpPos);
                }
                boundaryHelper.finishedIncludeStep();
                for (let i = 0; i < count; i++) {
                    const cOffset = i * 3;
                    linear_algebra_1.Vec3.set(_tmpPos, coordinates[cOffset], coordinates[cOffset + 1], coordinates[cOffset + 2]);
                    boundaryHelper.radiusPosition(_tmpPos);
                }
            }
            setBoundary(particles, { box: boundaryHelper.getBox(), sphere: boundaryHelper.getSphere() });
        }
        ;
        return particles._propertyData[Particle.BoundaryDescriptor.name];
    }
    Particle.getBoundary = getBoundary;
})(Particle || (exports.Particle = Particle = {}));
