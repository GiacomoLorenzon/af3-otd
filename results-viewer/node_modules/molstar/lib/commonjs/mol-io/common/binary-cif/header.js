"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBinaryCifHeader = getBinaryCifHeader;
exports.decodeBinaryCifHeader = decodeBinaryCifHeader;
exports.binaryCifHasCategory = binaryCifHasCategory;
exports.binaryCifHasColumn = binaryCifHasColumn;
const decode_1 = require("../msgpack/decode.js");
const HeaderCache = new WeakMap();
/** Memoized `decodeBinaryCifHeader`, keyed by the data buffer instance. */
function getBinaryCifHeader(data) {
    const cached = HeaderCache.get(data);
    if (cached)
        return cached;
    const header = decodeBinaryCifHeader(data);
    HeaderCache.set(data, header);
    return header;
}
/** Throws if the data is not valid MessagePack, mirroring `decodeMsgPack`. */
function decodeBinaryCifHeader(data) {
    const state = (0, decode_1.createMsgPackState)(data);
    const result = { version: '', encoder: '', dataBlocks: [] };
    const count = (0, decode_1.readMsgPackMapLength)(state);
    for (let i = 0; i < count; i++) {
        switch ((0, decode_1.parseMsgPackValue)(state)) {
            case 'version':
                result.version = (0, decode_1.parseMsgPackValue)(state);
                break;
            case 'encoder':
                result.encoder = (0, decode_1.parseMsgPackValue)(state);
                break;
            case 'dataBlocks':
                result.dataBlocks = readDataBlocks(state);
                break;
            default: (0, decode_1.skipMsgPackValue)(state);
        }
    }
    return result;
}
function readDataBlocks(state) {
    const blocks = [];
    const blockCount = (0, decode_1.readMsgPackArrayLength)(state);
    for (let i = 0; i < blockCount; i++) {
        const block = { header: '', categories: [] };
        const count = (0, decode_1.readMsgPackMapLength)(state);
        for (let j = 0; j < count; j++) {
            switch ((0, decode_1.parseMsgPackValue)(state)) {
                case 'header':
                    block.header = (0, decode_1.parseMsgPackValue)(state);
                    break;
                case 'categories':
                    block.categories = readCategories(state);
                    break;
                default: (0, decode_1.skipMsgPackValue)(state);
            }
        }
        blocks.push(block);
    }
    return blocks;
}
function readCategories(state) {
    const categories = [];
    const categoryCount = (0, decode_1.readMsgPackArrayLength)(state);
    for (let i = 0; i < categoryCount; i++) {
        const category = { name: '', rowCount: 0, columnNames: [] };
        const count = (0, decode_1.readMsgPackMapLength)(state);
        for (let j = 0; j < count; j++) {
            switch ((0, decode_1.parseMsgPackValue)(state)) {
                case 'name':
                    category.name = (0, decode_1.parseMsgPackValue)(state);
                    break;
                case 'rowCount':
                    category.rowCount = (0, decode_1.parseMsgPackValue)(state);
                    break;
                case 'columns':
                    category.columnNames = readColumnNames(state);
                    break;
                default: (0, decode_1.skipMsgPackValue)(state);
            }
        }
        categories.push(category);
    }
    return categories;
}
function readColumnNames(state) {
    const names = [];
    const columnCount = (0, decode_1.readMsgPackArrayLength)(state);
    for (let i = 0; i < columnCount; i++) {
        const count = (0, decode_1.readMsgPackMapLength)(state);
        for (let j = 0; j < count; j++) {
            // `data` and `mask` hold the encoded column payloads and are skipped without allocating.
            if ((0, decode_1.parseMsgPackValue)(state) === 'name')
                names.push((0, decode_1.parseMsgPackValue)(state));
            else
                (0, decode_1.skipMsgPackValue)(state);
        }
    }
    return names;
}
/** `categoryName` must include the leading underscore, e.g. `_atom_site`. */
function binaryCifHasCategory(header, categoryName) {
    for (const block of header.dataBlocks) {
        for (const category of block.categories) {
            if (category.name === categoryName)
                return true;
        }
    }
    return false;
}
/** `categoryName` must include the leading underscore, e.g. `_atom_site`. */
function binaryCifHasColumn(header, categoryName, columnName) {
    for (const block of header.dataBlocks) {
        for (const category of block.categories) {
            if (category.name !== categoryName)
                continue;
            for (const name of category.columnNames) {
                if (name === columnName)
                    return true;
            }
        }
    }
    return false;
}
