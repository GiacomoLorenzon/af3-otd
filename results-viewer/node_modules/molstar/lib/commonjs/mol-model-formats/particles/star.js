"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelionStarFormat = void 0;
exports.createParticleListFromRelionStar = createParticleListFromRelionStar;
const db_1 = require("../../mol-data/db.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../mol-model/custom-property.js");
const misc_1 = require("../../mol-math/misc.js");
const RelionCoordinateSpecs = [
    { x: 'rlnCenteredCoordinateXAngst', y: 'rlnCenteredCoordinateYAngst', z: 'rlnCenteredCoordinateZAngst', kind: 'angstrom' },
    { x: 'rlnCoordinateX', y: 'rlnCoordinateY', z: 'rlnCoordinateZ', kind: 'pixel' },
];
const RelionOriginSpecs = [
    { x: 'rlnOriginXAngst', y: 'rlnOriginYAngst', z: 'rlnOriginZAngst', kind: 'angstrom' },
    { x: 'rlnOriginX', y: 'rlnOriginY', z: 'rlnOriginZ', kind: 'pixel' },
];
const ParticleAngleSpec = {
    rot: 'rlnAngleRot', tilt: 'rlnAngleTilt', psi: 'rlnAnglePsi',
};
const SubtomogramAngleSpec = {
    rot: 'rlnTomoSubtomogramRot', tilt: 'rlnTomoSubtomogramTilt', psi: 'rlnTomoSubtomogramPsi',
};
const RelionPixelSizeFields = [
    'rlnTomoTiltSeriesPixelSize',
    'rlnImagePixelSize',
    'rlnMicrographPixelSize',
    'rlnDetectorPixelSize',
];
function getTripletColumns(particles, spec) {
    const x = particles[spec.x];
    const y = particles[spec.y];
    const z = particles[spec.z];
    if (!x.isDefined || !y.isDefined)
        return;
    return {
        x, y,
        z: z.isDefined ? z : void 0,
        rowCount: x.rowCount,
        kind: spec.kind,
    };
}
function getTripletColumnsFromSpecs(particles, specs) {
    for (const spec of specs) {
        const cols = getTripletColumns(particles, spec);
        if (cols)
            return cols;
    }
}
function readTriplet(out, cols, row) {
    return linear_algebra_1.Vec3.set(out, cols.x.value(row), cols.y.value(row), cols.z ? cols.z.value(row) : 0);
}
function readAngles(out, particles, row, spec) {
    out.rot = particles[spec.rot].value(row);
    out.tilt = particles[spec.tilt].value(row);
    out.psi = particles[spec.psi].value(row);
    return out;
}
function hasAngleColumns(particles, spec) {
    return particles[spec.rot].isDefined
        && particles[spec.tilt].isDefined
        && particles[spec.psi].isDefined;
}
function relionEulerToRotation(out, rot, tilt, psi) {
    // RELION's `Euler_angles2matrix(rot, tilt, psi)` (a.k.a. pyEM `euler2matrix`)
    // is the rotation that places the reference at the particle's orientation
    // in the tomogram. As a composition: A = (Rz(rot) Ry(tilt) Rz(psi))^T,
    // i.e. the transpose of the standard intrinsic ZYZ active matrix.
    const rotZ = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(rot), linear_algebra_1.Vec3.unitZ);
    const tiltY = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(tilt), linear_algebra_1.Vec3.unitY);
    const psiZ = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(psi), linear_algebra_1.Vec3.unitZ);
    linear_algebra_1.Mat4.mul(out, tiltY, psiZ);
    linear_algebra_1.Mat4.mul(out, rotZ, out);
    linear_algebra_1.Mat4.transpose(out, out);
    return out;
}
function buildRelionLabel(particleBlockHeader, tomograms, micrographs) {
    const base = particleBlockHeader || 'RELION';
    const filters = [];
    if (tomograms !== void 0 && tomograms.length > 0)
        filters.push(tomograms.join(', '));
    if (micrographs !== void 0 && micrographs.length > 0)
        filters.push(micrographs.join(', '));
    if (filters.length > 0) {
        return `${base} particles (${filters.join('; ')})`;
    }
    return `${base} particles`;
}
/** Find the first defined pixel-size column in the optics block. */
function getOpticsPixelSizeColumn(optics) {
    if (!optics)
        return;
    for (const name of RelionPixelSizeFields) {
        const col = optics[name];
        if (col.isDefined && col.rowCount > 0)
            return col;
    }
}
function resolvePixelSize(particles, optics, options) {
    const overrideValid = options.pixelSize !== void 0 && Number.isFinite(options.pixelSize) && options.pixelSize > 0;
    if (overrideValid)
        return { fixed: options.pixelSize, perRow: undefined, perGroup: undefined };
    // Per-row pixel size in the particles block takes precedence over the optics block.
    const particlePixelSizeCol = particles.rlnPixelSize;
    if (particlePixelSizeCol.isDefined && particlePixelSizeCol.rowCount > 0) {
        return { fixed: undefined, perRow: particlePixelSizeCol, perGroup: undefined };
    }
    const opticsCol = getOpticsPixelSizeColumn(optics);
    if (!opticsCol || !optics)
        return { fixed: undefined, perRow: undefined, perGroup: undefined };
    const opticsGroupCol = optics.rlnOpticsGroup;
    const particleGroupCol = particles.rlnOpticsGroup;
    if (opticsGroupCol.isDefined && particleGroupCol.isDefined) {
        const perGroup = new Map();
        for (let i = 0, n = opticsGroupCol.rowCount; i < n; ++i) {
            perGroup.set(opticsGroupCol.value(i), opticsCol.value(i));
        }
        return { fixed: undefined, perRow: undefined, perGroup };
    }
    return { fixed: opticsCol.value(0), perRow: undefined, perGroup: undefined };
}
/**
 * Build a `ParticleAttribute` for a single column by viewing it through `keys` (the mapping
 * from output particle index to source row). `Column.view` returns the original column
 * unchanged (no copy) when `keys` is the identity map, i.e. when no rows were filtered out.
 */
function buildAttributeColumn(col, keys) {
    if (!col.isDefined)
        return;
    const column = db_1.Column.view(col, keys);
    const count = keys.length;
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < count; i++) {
        if (column.valueKind(i) !== db_1.Column.ValueKinds.Present)
            continue;
        const v = column.value(i);
        if (isFinite(v)) {
            if (v < min)
                min = v;
            if (v > max)
                max = v;
        }
    }
    if (!isFinite(min))
        return;
    return { column, min, max };
}
function buildStarAttrMaps(keys, defs) {
    const attributes = new Map();
    for (const [key, label, col] of defs) {
        const built = buildAttributeColumn(col, keys);
        if (!built)
            continue;
        attributes.set(key, { label, ...built });
    }
    return attributes.size > 0 ? attributes : undefined;
}
function createParticleListFromRelionStar(data, options = {}) {
    var _a, _b;
    const { particleBlock, particles, optics } = data;
    const coordinateColumns = getTripletColumnsFromSpecs(particles, RelionCoordinateSpecs);
    if (!coordinateColumns)
        throw new Error(`Block '${particleBlock.header}' does not define supported particle coordinates.`);
    const originColumns = getTripletColumnsFromSpecs(particles, RelionOriginSpecs);
    const rowCount = coordinateColumns.rowCount;
    const tomoNameCol = particles.rlnTomoName;
    const micrographNameCol = particles.rlnMicrographName;
    const tomoFilter = options.tomograms !== void 0 && options.tomograms.length > 0
        ? new Set(options.tomograms)
        : void 0;
    const micrographFilter = options.micrographs !== void 0 && options.micrographs.length > 0
        ? new Set(options.micrographs)
        : void 0;
    const hasParticleAngles = hasAngleColumns(particles, ParticleAngleSpec);
    const hasSubtomogramAngles = hasAngleColumns(particles, SubtomogramAngleSpec);
    const hasRotations = hasParticleAngles || hasSubtomogramAngles;
    const { fixed: fixedPixelSize, perRow: perRowPixelSize, perGroup: perGroupPixelSize } = resolvePixelSize(particles, optics, options);
    const particleGroupCol = particles.rlnOpticsGroup;
    const _keys = new Int32Array(rowCount);
    const _coordinates = new Float32Array(rowCount * 3);
    const _rotations = hasRotations ? new Float32Array(rowCount * 4) : undefined;
    const _classCol = particles.rlnClassNumber;
    const _scoreCol = particles.rlnMaxValueProbDistribution;
    const _logCol = particles.rlnLogLikeliContribution;
    const _normCol = particles.rlnNormCorrection;
    const position = (0, linear_algebra_1.Vec3)();
    const originShift = (0, linear_algebra_1.Vec3)();
    const originRotation = (0, linear_algebra_1.Mat4)();
    const rotation = (0, linear_algebra_1.Mat4)();
    const subtomogram = (0, linear_algebra_1.Mat4)();
    const quaternion = (0, linear_algebra_1.Quat)();
    const particleAngles = { rot: 0, tilt: 0, psi: 0 };
    const subtomogramAngles = { rot: 0, tilt: 0, psi: 0 };
    let count = 0;
    for (let row = 0; row < rowCount; ++row) {
        if (tomoFilter !== void 0) {
            if (!tomoNameCol.isDefined)
                break;
            if (!tomoFilter.has(tomoNameCol.value(row)))
                continue;
        }
        if (micrographFilter !== void 0) {
            if (!micrographNameCol.isDefined)
                break;
            if (!micrographFilter.has(micrographNameCol.value(row)))
                continue;
        }
        const pixelScale = (_b = (_a = fixedPixelSize !== null && fixedPixelSize !== void 0 ? fixedPixelSize : perRowPixelSize === null || perRowPixelSize === void 0 ? void 0 : perRowPixelSize.value(row)) !== null && _a !== void 0 ? _a : (perGroupPixelSize && particleGroupCol.isDefined
            ? perGroupPixelSize.get(particleGroupCol.value(row))
            : undefined)) !== null && _b !== void 0 ? _b : 1;
        readTriplet(position, coordinateColumns, row);
        if (coordinateColumns.kind === 'pixel')
            linear_algebra_1.Vec3.scale(position, position, pixelScale);
        if (hasSubtomogramAngles) {
            readAngles(subtomogramAngles, particles, row, SubtomogramAngleSpec);
        }
        if (originColumns) {
            readTriplet(originShift, originColumns, row);
            if (originColumns.kind === 'pixel')
                linear_algebra_1.Vec3.scale(originShift, originShift, pixelScale);
            if (hasSubtomogramAngles) {
                relionEulerToRotation(originRotation, subtomogramAngles.rot, subtomogramAngles.tilt, subtomogramAngles.psi);
                linear_algebra_1.Vec3.transformMat4(originShift, originShift, originRotation);
            }
            linear_algebra_1.Vec3.sub(position, position, originShift);
        }
        _keys[count] = row;
        const cOffset = count * 3;
        _coordinates[cOffset + 0] = position[0];
        _coordinates[cOffset + 1] = position[1];
        _coordinates[cOffset + 2] = position[2];
        if (_rotations) {
            if (hasParticleAngles) {
                readAngles(particleAngles, particles, row, ParticleAngleSpec);
                relionEulerToRotation(rotation, particleAngles.rot, particleAngles.tilt, particleAngles.psi);
            }
            else {
                linear_algebra_1.Mat4.setIdentity(rotation);
            }
            if (hasSubtomogramAngles) {
                relionEulerToRotation(subtomogram, subtomogramAngles.rot, subtomogramAngles.tilt, subtomogramAngles.psi);
                linear_algebra_1.Mat4.mul(rotation, subtomogram, rotation);
            }
            linear_algebra_1.Quat.normalize(quaternion, linear_algebra_1.Quat.fromMat4(quaternion, rotation));
            const qOffset = count * 4;
            _rotations[qOffset + 0] = quaternion[0];
            _rotations[qOffset + 1] = quaternion[1];
            _rotations[qOffset + 2] = quaternion[2];
            _rotations[qOffset + 3] = quaternion[3];
        }
        ++count;
    }
    if (count === 0) {
        const filterDesc = [];
        if (tomoFilter !== void 0)
            filterDesc.push(`tomograms '${options.tomograms.join(', ')}'`);
        if (micrographFilter !== void 0)
            filterDesc.push(`micrographs '${options.micrographs.join(', ')}'`);
        throw new Error(filterDesc.length > 0
            ? `No RELION particle rows matched ${filterDesc.join(' and ')}.`
            : `Block '${particleBlock.header}' does not contain any readable particle rows.`);
    }
    const keys = count === rowCount ? _keys : _keys.slice(0, count);
    const coordinates = count === rowCount ? _coordinates : _coordinates.slice(0, count * 3);
    const rotations = _rotations && (count === rowCount ? _rotations : _rotations.slice(0, count * 4));
    const attributes = buildStarAttrMaps(keys, [
        ['class', 'Class', _classCol],
        ['score', 'Score', _scoreCol],
        ['logLikelihood', 'Log-Likelihood', _logCol],
        ['normCorrection', 'Norm Correction', _normCol],
    ]);
    const radii = options.particleRadius && options.particleRadius > 0
        ? new Float32Array(count).fill(options.particleRadius)
        : undefined;
    return {
        label: buildRelionLabel(particleBlock.header, options.tomograms, options.micrographs),
        count,
        keys,
        targets: new Int32Array(count),
        targetInfo: new Map([[0, {}]]),
        coordinates,
        rotations,
        radii,
        attributes,
        getParticleLabel: (index) => {
            const row = keys[index];
            const tomoName = tomoNameCol.isDefined ? tomoNameCol.value(row) : undefined;
            const micrographName = micrographNameCol.isDefined ? micrographNameCol.value(row) : undefined;
            const label = [`#${row + 1}`];
            if (tomoName)
                label.push(tomoName);
            if (micrographName)
                label.push(micrographName);
            return label.join(' | ');
        },
        sourceData: RelionStarFormat.create(data),
        customProperties: new custom_property_1.CustomProperties(),
        _propertyData: Object.create(null),
    };
}
var RelionStarFormat;
(function (RelionStarFormat) {
    function is(x) {
        return (x === null || x === void 0 ? void 0 : x.kind) === 'relion-star';
    }
    RelionStarFormat.is = is;
    function create(relionStar) {
        return { kind: 'relion-star', name: 'relion-star', data: relionStar };
    }
    RelionStarFormat.create = create;
})(RelionStarFormat || (exports.RelionStarFormat = RelionStarFormat = {}));
