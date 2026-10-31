"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DynamoTblFormat = void 0;
exports.getDynamoTblTomogramIds = getDynamoTblTomogramIds;
exports.createParticleListFromDynamoTbl = createParticleListFromDynamoTbl;
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../mol-model/custom-property.js");
const db_1 = require("../../mol-data/db.js");
const misc_1 = require("../../mol-math/misc.js");
function dynamoEulerToRotation(out, tdrot, tilt, narot) {
    const tdrotZ = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(-tdrot), linear_algebra_1.Vec3.unitZ);
    const tiltX = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(tilt), linear_algebra_1.Vec3.unitX);
    const narotZ = linear_algebra_1.Mat4.fromRotation((0, linear_algebra_1.Mat4)(), (0, misc_1.degToRad)(-narot), linear_algebra_1.Vec3.unitZ);
    linear_algebra_1.Mat4.mul(out, tiltX, tdrotZ);
    linear_algebra_1.Mat4.mul(out, narotZ, out);
    return out;
}
function buildDynamoLabel(tomos) {
    if (tomos !== void 0 && tomos.length > 0) {
        return tomos.length === 1
            ? `Dynamo particles (tomo ${tomos[0]})`
            : `Dynamo particles (tomos ${tomos.join(', ')})`;
    }
    return 'Dynamo particles';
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
function buildTblAttrMaps(keys, defs) {
    const attributes = new Map();
    for (const [key, label, col] of defs) {
        const built = buildAttributeColumn(col, keys);
        if (!built)
            continue;
        attributes.set(key, { label, ...built });
    }
    return attributes.size > 0 ? attributes : undefined;
}
function getDynamoTblTomogramIds(data) {
    const tomograms = new Set();
    const tomo = data.fields.tomo;
    for (let i = 0, il = tomo.rowCount; i < il; ++i) {
        if (tomo.valueKind(i) !== db_1.Column.ValueKinds.Present)
            continue;
        const v = tomo.value(i);
        if (Number.isFinite(v))
            tomograms.add(v);
    }
    return Array.from(tomograms).sort((a, b) => a - b);
}
function createParticleListFromDynamoTbl(data, options = {}) {
    var _a, _b;
    const { x, y, z, dx, dy, dz, tdrot, tilt, narot, tomo, reg, apix } = data.fields;
    const classCol = data.fields.class;
    const annotationCol = data.fields.annotation;
    const rowCount = data.rowCount;
    const tomoFilter = ((_a = options.tomos) === null || _a === void 0 ? void 0 : _a.length)
        ? new Set(options.tomos)
        : void 0;
    const _keys = new Int32Array(rowCount);
    const _coordinates = new Float32Array(rowCount * 3);
    const _rotations = new Float32Array(rowCount * 4);
    const ccCol = data.fields.cc;
    const cc2Col = data.fields.cc2;
    const rotation = (0, linear_algebra_1.Mat4)();
    const quaternion = (0, linear_algebra_1.Quat)();
    let count = 0;
    for (let row = 0; row < rowCount; ++row) {
        if (tomoFilter !== void 0 && !tomoFilter.has(tomo.value(row)))
            continue;
        let ps = 1;
        if (options.pixelSize) {
            ps = options.pixelSize;
        }
        else if (apix.valueKind(row) === db_1.Column.ValueKinds.Present) {
            ps = apix.value(row);
        }
        const cOffset = count * 3;
        _coordinates[cOffset + 0] = (x.value(row) + dx.value(row)) * ps;
        _coordinates[cOffset + 1] = (y.value(row) + dy.value(row)) * ps;
        _coordinates[cOffset + 2] = (z.value(row) + dz.value(row)) * ps;
        dynamoEulerToRotation(rotation, tdrot.value(row), tilt.value(row), narot.value(row));
        linear_algebra_1.Quat.normalize(quaternion, linear_algebra_1.Quat.fromMat4(quaternion, rotation));
        const qOffset = count * 4;
        _rotations[qOffset + 0] = quaternion[0];
        _rotations[qOffset + 1] = quaternion[1];
        _rotations[qOffset + 2] = quaternion[2];
        _rotations[qOffset + 3] = quaternion[3];
        _keys[count] = row;
        ++count;
    }
    if (count === 0) {
        throw new Error(tomoFilter !== void 0
            ? `No Dynamo particle rows matched tomos '${options.tomos.join(', ')}'.`
            : 'No readable Dynamo table rows were found.');
    }
    const keys = count === rowCount ? _keys : _keys.slice(0, count);
    const coordinates = count === rowCount ? _coordinates : _coordinates.slice(0, count * 3);
    const rotations = count === rowCount ? _rotations : _rotations.slice(0, count * 4);
    const attributes = buildTblAttrMaps(keys, [
        ['cc', 'CC', ccCol],
        ['cc2', 'CC2', cc2Col],
        ['class', 'Class', classCol],
    ]);
    const radii = options.particleRadius && options.particleRadius > 0
        ? new Float32Array(count).fill(options.particleRadius)
        : undefined;
    return {
        label: (_b = options.label) !== null && _b !== void 0 ? _b : buildDynamoLabel(options.tomos),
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
            const parts = [`#${row + 1}`];
            if (tomo.valueKind(row) === db_1.Column.ValueKinds.Present)
                parts.push(`tomo ${tomo.value(row)}`);
            if (reg.valueKind(row) === db_1.Column.ValueKinds.Present)
                parts.push(`reg ${reg.value(row)}`);
            if (classCol.valueKind(row) === db_1.Column.ValueKinds.Present)
                parts.push(`class ${classCol.value(row)}`);
            if (annotationCol.valueKind(row) === db_1.Column.ValueKinds.Present)
                parts.push(`ann ${annotationCol.value(row)}`);
            return parts.join(' | ');
        },
        sourceData: DynamoTblFormat.create(data),
        customProperties: new custom_property_1.CustomProperties(),
        _propertyData: Object.create(null),
    };
}
var DynamoTblFormat;
(function (DynamoTblFormat) {
    function is(x) {
        return (x === null || x === void 0 ? void 0 : x.kind) === 'dynamo-tbl';
    }
    DynamoTblFormat.is = is;
    function create(dynamoTbl) {
        return { kind: 'dynamo-tbl', name: 'dynamo-tbl', data: dynamoTbl };
    }
    DynamoTblFormat.create = create;
})(DynamoTblFormat || (exports.DynamoTblFormat = DynamoTblFormat = {}));
