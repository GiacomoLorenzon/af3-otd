/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { createMsgPackState, parseMsgPackValue, readMsgPackArrayLength, readMsgPackMapLength, skipMsgPackValue } from '../msgpack/decode.js';
const HeaderCache = new WeakMap();
/** Memoized `decodeBinaryCifHeader`, keyed by the data buffer instance. */
export function getBinaryCifHeader(data) {
    const cached = HeaderCache.get(data);
    if (cached)
        return cached;
    const header = decodeBinaryCifHeader(data);
    HeaderCache.set(data, header);
    return header;
}
/** Throws if the data is not valid MessagePack, mirroring `decodeMsgPack`. */
export function decodeBinaryCifHeader(data) {
    const state = createMsgPackState(data);
    const result = { version: '', encoder: '', dataBlocks: [] };
    const count = readMsgPackMapLength(state);
    for (let i = 0; i < count; i++) {
        switch (parseMsgPackValue(state)) {
            case 'version':
                result.version = parseMsgPackValue(state);
                break;
            case 'encoder':
                result.encoder = parseMsgPackValue(state);
                break;
            case 'dataBlocks':
                result.dataBlocks = readDataBlocks(state);
                break;
            default: skipMsgPackValue(state);
        }
    }
    return result;
}
function readDataBlocks(state) {
    const blocks = [];
    const blockCount = readMsgPackArrayLength(state);
    for (let i = 0; i < blockCount; i++) {
        const block = { header: '', categories: [] };
        const count = readMsgPackMapLength(state);
        for (let j = 0; j < count; j++) {
            switch (parseMsgPackValue(state)) {
                case 'header':
                    block.header = parseMsgPackValue(state);
                    break;
                case 'categories':
                    block.categories = readCategories(state);
                    break;
                default: skipMsgPackValue(state);
            }
        }
        blocks.push(block);
    }
    return blocks;
}
function readCategories(state) {
    const categories = [];
    const categoryCount = readMsgPackArrayLength(state);
    for (let i = 0; i < categoryCount; i++) {
        const category = { name: '', rowCount: 0, columnNames: [] };
        const count = readMsgPackMapLength(state);
        for (let j = 0; j < count; j++) {
            switch (parseMsgPackValue(state)) {
                case 'name':
                    category.name = parseMsgPackValue(state);
                    break;
                case 'rowCount':
                    category.rowCount = parseMsgPackValue(state);
                    break;
                case 'columns':
                    category.columnNames = readColumnNames(state);
                    break;
                default: skipMsgPackValue(state);
            }
        }
        categories.push(category);
    }
    return categories;
}
function readColumnNames(state) {
    const names = [];
    const columnCount = readMsgPackArrayLength(state);
    for (let i = 0; i < columnCount; i++) {
        const count = readMsgPackMapLength(state);
        for (let j = 0; j < count; j++) {
            // `data` and `mask` hold the encoded column payloads and are skipped without allocating.
            if (parseMsgPackValue(state) === 'name')
                names.push(parseMsgPackValue(state));
            else
                skipMsgPackValue(state);
        }
    }
    return names;
}
/** `categoryName` must include the leading underscore, e.g. `_atom_site`. */
export function binaryCifHasCategory(header, categoryName) {
    for (const block of header.dataBlocks) {
        for (const category of block.categories) {
            if (category.name === categoryName)
                return true;
        }
    }
    return false;
}
/** `categoryName` must include the leading underscore, e.g. `_atom_site`. */
export function binaryCifHasColumn(header, categoryName, columnName) {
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
