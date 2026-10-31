"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CryoEtDataPortalNdjsonFormat = void 0;
exports.createParticleListFromCryoEtDataPortalNdjson = createParticleListFromCryoEtDataPortalNdjson;
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../mol-model/custom-property.js");
function setRotationFromRowMajor3x3(out, values) {
    linear_algebra_1.Mat4.setIdentity(out);
    linear_algebra_1.Mat4.setValue(out, 0, 0, values[0][0]);
    linear_algebra_1.Mat4.setValue(out, 0, 1, values[0][1]);
    linear_algebra_1.Mat4.setValue(out, 0, 2, values[0][2]);
    linear_algebra_1.Mat4.setValue(out, 1, 0, values[1][0]);
    linear_algebra_1.Mat4.setValue(out, 1, 1, values[1][1]);
    linear_algebra_1.Mat4.setValue(out, 1, 2, values[1][2]);
    linear_algebra_1.Mat4.setValue(out, 2, 0, values[2][0]);
    linear_algebra_1.Mat4.setValue(out, 2, 1, values[2][1]);
    linear_algebra_1.Mat4.setValue(out, 2, 2, values[2][2]);
    return out;
}
function buildCryoEtLabel(type) {
    if (type)
        return `CryoET Data Portal particles (${type})`;
    return 'CryoET Data Portal particles';
}
function createParticleListFromCryoEtDataPortalNdjson(data, options) {
    const pixelSize = options.pixelSize || 1;
    const recordCount = data.records.length;
    const typeFilter = options.type;
    let acceptedCount = 0;
    let hasAnyRotation = false;
    for (let i = 0; i < recordCount; ++i) {
        const record = data.records[i];
        if (typeFilter && record.type !== typeFilter)
            continue;
        ++acceptedCount;
        if (record.type === 'orientedPoint')
            hasAnyRotation = true;
    }
    if (acceptedCount === 0) {
        throw new Error(typeFilter
            ? `No CryoET Data Portal ndjson records matched type '${typeFilter}'.`
            : 'No readable CryoET Data Portal ndjson particle records were found.');
    }
    const keys = new Int32Array(acceptedCount);
    const coordinates = new Float32Array(acceptedCount * 3);
    const rotations = hasAnyRotation ? new Float32Array(acceptedCount * 4) : undefined;
    const rotation = (0, linear_algebra_1.Mat4)();
    const quaternion = (0, linear_algebra_1.Quat)();
    let count = 0;
    for (let i = 0; i < recordCount; ++i) {
        const record = data.records[i];
        if (typeFilter && record.type !== typeFilter)
            continue;
        const cOffset = count * 3;
        coordinates[cOffset + 0] = record.location.x * pixelSize;
        coordinates[cOffset + 1] = record.location.y * pixelSize;
        coordinates[cOffset + 2] = record.location.z * pixelSize;
        if (rotations) {
            if (record.type === 'orientedPoint') {
                setRotationFromRowMajor3x3(rotation, record.xyz_rotation_matrix);
                linear_algebra_1.Quat.normalize(quaternion, linear_algebra_1.Quat.fromMat4(quaternion, rotation));
            }
            else {
                linear_algebra_1.Quat.setIdentity(quaternion);
            }
            const qOffset = count * 4;
            rotations[qOffset + 0] = quaternion[0];
            rotations[qOffset + 1] = quaternion[1];
            rotations[qOffset + 2] = quaternion[2];
            rotations[qOffset + 3] = quaternion[3];
        }
        keys[count] = i;
        ++count;
    }
    const radii = options.particleRadius && options.particleRadius > 0
        ? new Float32Array(count).fill(options.particleRadius)
        : undefined;
    return {
        label: buildCryoEtLabel(options.type),
        count,
        keys,
        targets: new Int32Array(count),
        targetInfo: new Map([[0, {}]]),
        coordinates,
        rotations,
        radii,
        getParticleLabel: (index) => {
            const i = keys[index];
            const record = data.records[i];
            return `#${i + 1} | ${record.type}`;
        },
        sourceData: CryoEtDataPortalNdjsonFormat.create(data),
        customProperties: new custom_property_1.CustomProperties(),
        _propertyData: Object.create(null),
    };
}
var CryoEtDataPortalNdjsonFormat;
(function (CryoEtDataPortalNdjsonFormat) {
    function is(x) {
        return (x === null || x === void 0 ? void 0 : x.kind) === 'cryoet-data-portal-ndjson';
    }
    CryoEtDataPortalNdjsonFormat.is = is;
    function create(ndjson) {
        return { kind: 'cryoet-data-portal-ndjson', name: 'cryoet-data-portal-ndjson', data: ndjson };
    }
    CryoEtDataPortalNdjsonFormat.create = create;
})(CryoEtDataPortalNdjsonFormat || (exports.CryoEtDataPortalNdjsonFormat = CryoEtDataPortalNdjsonFormat = {}));
