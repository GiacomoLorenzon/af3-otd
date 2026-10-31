"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmDataType = exports.EmMachineCoding = exports.EmHeader_Size = void 0;
exports.parseArtiatomiEm = parseArtiatomiEm;
const mol_task_1 = require("../../../mol-task/index.js");
const result_1 = require("../result.js");
// EM file format specification:
// https://github.com/uermel/Artiatomi/wiki/EM-(file-format)
/** EM file header size in bytes. */
exports.EmHeader_Size = 512;
/** Machine coding values stored in byte 0 of the EM header. */
exports.EmMachineCoding = {
    OS9: 0,
    VAX: 1,
    Convex: 2,
    SGI: 3,
    Mac: 5,
    PC: 6,
};
/** Data type coding values stored in byte 3 of the EM header. */
exports.EmDataType = {
    Byte: 1, // 1 byte  (signed int8)
    Short: 2, // 2 bytes (signed int16)
    Int: 4, // 4 bytes (signed int32)
    Float: 5, // 4 bytes (float32)
    Complex: 8, // 8 bytes (two float32 values)
    Double: 9, // 8 bytes (float64)
};
function isLittleEndian(machineCoding) {
    // VAX (1) and PC (6) write little-endian data; all other machine codes are big-endian.
    return machineCoding === exports.EmMachineCoding.VAX || machineCoding === exports.EmMachineCoding.PC;
}
function bytesPerElement(dataType) {
    switch (dataType) {
        case exports.EmDataType.Byte: return 1;
        case exports.EmDataType.Short: return 2;
        case exports.EmDataType.Int: return 4;
        case exports.EmDataType.Float: return 4;
        case exports.EmDataType.Complex: return 8;
        case exports.EmDataType.Double: return 8;
        default: return -1;
    }
}
async function parseInternal(data) {
    if (data.length < exports.EmHeader_Size) {
        return result_1.ReaderResult.error(`EM file too short to contain a valid header (${data.length} < ${exports.EmHeader_Size}).`);
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const machineCoding = view.getUint8(0);
    const dataType = view.getUint8(3);
    const le = isLittleEndian(machineCoding);
    const dimX = view.getInt32(4, le);
    const dimY = view.getInt32(8, le);
    const dimZ = view.getInt32(12, le);
    if (dimX <= 0 || dimY <= 0 || dimZ <= 0) {
        return result_1.ReaderResult.error(`Invalid EM file dimensions: ${dimX} x ${dimY} x ${dimZ}.`);
    }
    const bpe = bytesPerElement(dataType);
    if (bpe < 0) {
        return result_1.ReaderResult.error(`Unsupported EM data type: ${dataType}.`);
    }
    const elementCount = dimX * dimY * dimZ;
    const expectedSize = exports.EmHeader_Size + elementCount * bpe;
    if (data.length < expectedSize) {
        return result_1.ReaderResult.error(`EM file too short: expected ${expectedSize} bytes, got ${data.length}.`);
    }
    const offset = exports.EmHeader_Size;
    let typedData;
    switch (dataType) {
        case exports.EmDataType.Byte: {
            const arr = new Int8Array(elementCount);
            for (let i = 0; i < elementCount; i++)
                arr[i] = view.getInt8(offset + i);
            typedData = arr;
            break;
        }
        case exports.EmDataType.Short: {
            const arr = new Int16Array(elementCount);
            for (let i = 0; i < elementCount; i++)
                arr[i] = view.getInt16(offset + i * 2, le);
            typedData = arr;
            break;
        }
        case exports.EmDataType.Int: {
            const arr = new Int32Array(elementCount);
            for (let i = 0; i < elementCount; i++)
                arr[i] = view.getInt32(offset + i * 4, le);
            typedData = arr;
            break;
        }
        case exports.EmDataType.Float: {
            const arr = new Float32Array(elementCount);
            for (let i = 0; i < elementCount; i++)
                arr[i] = view.getFloat32(offset + i * 4, le);
            typedData = arr;
            break;
        }
        case exports.EmDataType.Complex: {
            // Interleaved (real, imaginary) pairs: length = 2 * elementCount.
            const arr = new Float32Array(elementCount * 2);
            for (let i = 0; i < elementCount; i++) {
                arr[i * 2] = view.getFloat32(offset + i * 8, le); // real
                arr[i * 2 + 1] = view.getFloat32(offset + i * 8 + 4, le); // imaginary
            }
            typedData = arr;
            break;
        }
        case exports.EmDataType.Double: {
            const arr = new Float64Array(elementCount);
            for (let i = 0; i < elementCount; i++)
                arr[i] = view.getFloat64(offset + i * 8, le);
            typedData = arr;
            break;
        }
        default:
            return result_1.ReaderResult.error(`Unsupported EM data type: ${dataType}.`);
    }
    const header = { machineCoding, dataType, dimX, dimY, dimZ, isLittleEndian: le };
    return result_1.ReaderResult.success({ header, data: typedData });
}
function parseArtiatomiEm(data) {
    return mol_task_1.Task.create('Parse Artiatomi EM', async () => {
        return await parseInternal(data);
    });
}
