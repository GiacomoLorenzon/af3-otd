"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 *
 * Parser for Simularium trajectory files (JSON and binary variants).
 * The binary layout mirrors the reference implementation in
 * https://github.com/simularium/simularium-viewer (BinaryFileReader.ts).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSimularium = parseSimularium;
const mol_task_1 = require("../../../mol-task/index.js");
const result_1 = require("../result.js");
/** 16-byte ASCII signature at the start of a binary Simularium file. */
const SIGNATURE = 'SIMULARIUMBINARY';
/** Size in bytes of a block header (`type` int + `size` int). */
const BLOCK_HEADER_SIZE = 8;
/** Number of 32-bit ints in the file header before the block table-of-contents. */
const OFFSET_TO_TABLE_OF_CONTENTS = 3;
var BlockType;
(function (BlockType) {
    BlockType[BlockType["SpatialDataJson"] = 0] = "SpatialDataJson";
    BlockType[BlockType["TrajectoryInfoJson"] = 1] = "TrajectoryInfoJson";
    BlockType[BlockType["PlotDataJson"] = 2] = "PlotDataJson";
    BlockType[BlockType["SpatialDataBinary"] = 3] = "SpatialDataBinary";
})(BlockType || (BlockType = {}));
function hasBinarySignature(data) {
    if (data.length < SIGNATURE.length)
        return false;
    for (let i = 0; i < SIGNATURE.length; ++i) {
        if (data[i] !== SIGNATURE.charCodeAt(i))
            return false;
    }
    return true;
}
function decodeUtf8(data, byteOffset, byteLength) {
    const view = new Uint8Array(data.buffer, data.byteOffset + byteOffset, byteLength);
    // Trim any trailing null padding bytes before decoding.
    return new TextDecoder('utf-8').decode(view).replace(/\0+$/, '');
}
function framesFromBundleData(bundleData) {
    if (!Array.isArray(bundleData)) {
        throw new Error('Simularium spatial data has no bundleData array.');
    }
    const frames = [];
    for (let i = 0; i < bundleData.length; ++i) {
        const bundle = bundleData[i];
        const values = Array.isArray(bundle === null || bundle === void 0 ? void 0 : bundle.data) ? bundle.data : [];
        frames.push({
            frameNumber: typeof (bundle === null || bundle === void 0 ? void 0 : bundle.frameNumber) === 'number' ? bundle.frameNumber : i,
            time: typeof (bundle === null || bundle === void 0 ? void 0 : bundle.time) === 'number' ? bundle.time : 0,
            data: Float32Array.from(values),
        });
    }
    return frames;
}
function parseJson(data) {
    var _a;
    const text = decodeUtf8(data, 0, data.byteLength);
    const json = JSON.parse(text);
    const trajectoryInfo = json === null || json === void 0 ? void 0 : json.trajectoryInfo;
    if (!trajectoryInfo) {
        return result_1.ReaderResult.error('Simularium JSON is missing the trajectoryInfo object.');
    }
    const frames = framesFromBundleData((_a = json === null || json === void 0 ? void 0 : json.spatialData) === null || _a === void 0 ? void 0 : _a.bundleData);
    return result_1.ReaderResult.success({ trajectoryInfo, frames });
}
function readHeaderBlocks(view) {
    let p = SIGNATURE.length;
    const headerLength = view.getUint32(p + 0, true);
    const nBlocks = view.getUint32(p + 8, true);
    if (nBlocks < 1)
        throw new Error('Simularium binary file has no blocks.');
    const blocks = [];
    p += OFFSET_TO_TABLE_OF_CONTENTS * 4;
    for (let i = 0; i < nBlocks; ++i) {
        blocks.push({
            offset: view.getUint32(p + 0, true),
            type: view.getUint32(p + 4, true),
            size: view.getUint32(p + 8, true),
        });
        p += 12;
    }
    if (blocks[0].offset !== headerLength) {
        throw new Error('Simularium binary header length does not match the first block offset.');
    }
    return blocks;
}
function readSpatialDataBinary(view, block) {
    // Block content begins after the block header; frame offsets are stored relative
    // to the start of the block (i.e. including the block header).
    let p = block.offset + BLOCK_HEADER_SIZE;
    p += 4; // skip spatial data version
    const nFrames = view.getUint32(p, true);
    p += 4;
    const frameOffsets = new Int32Array(nFrames);
    const frameLengths = new Int32Array(nFrames);
    for (let i = 0; i < nFrames; ++i) {
        frameOffsets[i] = view.getUint32(p + 0, true);
        frameLengths[i] = view.getUint32(p + 4, true);
        p += 8;
    }
    const frames = [];
    for (let i = 0; i < nFrames; ++i) {
        const frameStart = block.offset + frameOffsets[i];
        const frameNumber = view.getUint32(frameStart + 0, true);
        const time = view.getFloat32(frameStart + 4, true);
        // frameStart + 8 holds nAgents; the remaining bytes are the agent buffer.
        const agentByteStart = frameStart + 12;
        const agentFloatCount = Math.max(0, (frameLengths[i] - 12) >> 2);
        const agentData = new Float32Array(agentFloatCount);
        for (let k = 0; k < agentFloatCount; ++k) {
            agentData[k] = view.getFloat32(agentByteStart + k * 4, true);
        }
        frames.push({ frameNumber, time, data: agentData });
    }
    return frames;
}
function parseBinary(data) {
    var _a;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const blocks = readHeaderBlocks(view);
    let trajectoryInfo;
    let frames;
    for (const block of blocks) {
        const blockType = view.getUint32(block.offset, true);
        if (blockType !== block.type) {
            return result_1.ReaderResult.error(`Simularium block type mismatch: header ${block.type}, block ${blockType}.`);
        }
        switch (blockType) {
            case BlockType.TrajectoryInfoJson: {
                if (trajectoryInfo)
                    break;
                const text = decodeUtf8(data, block.offset + BLOCK_HEADER_SIZE, block.size - BLOCK_HEADER_SIZE);
                trajectoryInfo = JSON.parse(text);
                break;
            }
            case BlockType.SpatialDataBinary: {
                if (!frames)
                    frames = readSpatialDataBinary(view, block);
                break;
            }
            case BlockType.SpatialDataJson: {
                if (!frames) {
                    const text = decodeUtf8(data, block.offset + BLOCK_HEADER_SIZE, block.size - BLOCK_HEADER_SIZE);
                    frames = framesFromBundleData((_a = JSON.parse(text)) === null || _a === void 0 ? void 0 : _a.bundleData);
                }
                break;
            }
            case BlockType.PlotDataJson:
                // TODO: implement plot data parsing if needed
                break;
        }
    }
    if (!trajectoryInfo)
        return result_1.ReaderResult.error('No Simularium trajectory info block found.');
    if (!frames)
        return result_1.ReaderResult.error('No Simularium spatial data block found.');
    return result_1.ReaderResult.success({ trajectoryInfo, frames });
}
function parseSimularium(data) {
    return mol_task_1.Task.create('Parse Simularium', async () => {
        try {
            return hasBinarySignature(data) ? parseBinary(data) : parseJson(data);
        }
        catch (e) {
            return result_1.ReaderResult.error(`Failed to parse Simularium file: ${e}`);
        }
    });
}
