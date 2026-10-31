"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.readParticleOperators = readParticleOperators;
exports.getParticleOperatorId = getParticleOperatorId;
exports.getParticleOperatorIndex = getParticleOperatorIndex;
exports.getParticleOperator = getParticleOperator;
exports.expandOperatorCombinations = expandOperatorCombinations;
exports.composeOperatorCombination = composeOperatorCombination;
exports.formatOperatorCombination = formatOperatorCombination;
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
/** Resolves the tensor field names once instead of per row (see `Data.tensorFieldNameGetter`). */
function getTensorFields(category, key, rank) {
    const { fieldNames } = category;
    const offset = (fieldNames.includes(`${key}[0]`) || fieldNames.includes(`${key}[0][0]`)) ? 0 : 1;
    const underscore = fieldNames.includes(`${key}_1`) || fieldNames.includes(`${key}_11`);
    const fields = [];
    if (rank === 1) {
        for (let i = 0; i < 3; ++i) {
            fields.push(category.getField(underscore ? `${key}_${i + offset}` : `${key}[${i + offset}]`));
        }
    }
    else {
        for (let i = 0; i < 3; ++i) {
            for (let j = 0; j < 3; ++j) {
                fields.push(category.getField(underscore ? `${key}_${i + offset}${j + offset}` : `${key}[${i + offset}][${j + offset}]`));
            }
        }
    }
    return fields;
}
function readParticleOperators(block) {
    const category = block.categories['pdbx_struct_oper_list'];
    if (!category)
        return { count: 0, data: new Float64Array(0) };
    const count = category.rowCount;
    const data = new Float64Array(count * 16);
    const m = getTensorFields(category, 'matrix', 2);
    const v = getTensorFields(category, 'vector', 1);
    for (let row = 0; row < count; ++row) {
        const o = row * 16;
        for (let i = 0; i < 3; ++i) {
            for (let j = 0; j < 3; ++j) {
                const f = m[i * 3 + j];
                data[o + j * 4 + i] = f ? f.float(row) : 0;
            }
            const fv = v[i];
            data[o + 12 + i] = fv ? fv.float(row) : 0;
        }
        data[o + 15] = 1;
    }
    const idField = category.getField('id');
    if (!idField)
        return { count, data };
    const idInfo = isSerialIdField(idField, count);
    if (idInfo.isSerial)
        return { count, data };
    if (idInfo.integerIds) {
        const index = new Map();
        for (let row = 0; row < count; ++row)
            index.set(idInfo.integerIds[row], row);
        return { count, data, ids: idInfo.integerIds, index };
    }
    // Rare: non-serial ids (e.g. 'P', 'X0'), pay for the string table.
    const ids = new Array(count);
    const index = new Map();
    for (let row = 0; row < count; ++row) {
        const id = idField.str(row);
        ids[row] = id;
        index.set(id, row);
    }
    return { count, data, ids, index };
}
/** Perfectly serial ids require no storage; canonical integer ids with gaps use a compact array. */
function isSerialIdField(idField, count) {
    for (let row = 0; row < count; ++row) {
        const id = idField.int(row);
        if (id !== row + 1) {
            const integerIds = new Int32Array(count);
            for (let i = 0; i < row; ++i)
                integerIds[i] = i + 1;
            for (let i = row; i < count; ++i) {
                const integerId = idField.int(i);
                if (idField.str(i) !== `${integerId}`)
                    return { isSerial: false };
                integerIds[i] = integerId;
            }
            return { isSerial: false, integerIds };
        }
    }
    return { isSerial: true };
}
function getParticleOperatorId(ops, operatorIndex) {
    return ops.ids ? `${ops.ids[operatorIndex]}` : `${operatorIndex + 1}`;
}
function getParticleOperatorIndex(ops, id) {
    var _a, _b;
    if (ops.ids instanceof Int32Array) {
        const integerId = +id;
        if (!Number.isInteger(integerId) || `${integerId}` !== id)
            return -1;
        return (_a = ops.index.get(integerId)) !== null && _a !== void 0 ? _a : -1;
    }
    if (ops.index)
        return (_b = ops.index.get(id)) !== null && _b !== void 0 ? _b : -1;
    const i = +id - 1;
    return Number.isInteger(i) && i >= 0 && i < ops.count ? i : -1;
}
function getParticleOperator(ops, operatorIndex, out) {
    const { data } = ops;
    const o = operatorIndex * 16;
    for (let k = 0; k < 16; ++k)
        out[k] = data[o + k];
    return out;
}
/**
 * Index-based counterpart of `expandOperators`, producing the same combinations in the same
 * order without allocating a `string[]` per combination.
 */
function expandOperatorCombinations(operatorList, ops) {
    const stride = operatorList.length;
    let count = 1;
    for (let i = 0; i < stride; ++i)
        count *= operatorList[i].length;
    const indices = new Int32Array(count * stride);
    const current = new Int32Array(stride);
    expandInto(operatorList, ops, indices, stride, stride - 1, current, 0);
    return { count, stride, indices };
}
function expandInto(operatorList, ops, out, stride, i, current, offset) {
    if (i < 0) {
        out.set(current, offset);
        return offset + stride;
    }
    const ids = operatorList[i];
    for (let j = 0, jl = ids.length; j < jl; ++j) {
        const oi = getParticleOperatorIndex(ops, ids[j]);
        if (oi < 0)
            throw new Error(`Operator '${ids[j]}' not found in _pdbx_struct_oper_list.`);
        current[i] = oi;
        offset = expandInto(operatorList, ops, out, stride, i - 1, current, offset);
    }
    return offset;
}
const _scratch = (0, linear_algebra_1.Mat4)();
/** Multiply the operators of a combination left-to-right; the first one is outermost. */
function composeOperatorCombination(ops, combinations, combinationIndex, out) {
    const { stride, indices } = combinations;
    const o = combinationIndex * stride;
    if (stride === 1)
        return getParticleOperator(ops, indices[o], out);
    linear_algebra_1.Mat4.setIdentity(out);
    for (let k = 0; k < stride; ++k) {
        getParticleOperator(ops, indices[o + k], _scratch);
        linear_algebra_1.Mat4.mul(out, out, _scratch);
    }
    return out;
}
/** Takes only the ids so label closures do not retain the whole matrix array. */
function formatOperatorCombination(ids, combinations, combinationIndex) {
    const { stride, indices } = combinations;
    const o = combinationIndex * stride;
    if (stride === 1)
        return ids ? `${ids[indices[o]]}` : `${indices[o] + 1}`;
    let s = '';
    for (let k = 0; k < stride; ++k) {
        if (k > 0)
            s += '×';
        s += ids ? ids[indices[o + k]] : `${indices[o + k] + 1}`;
    }
    return s;
}
