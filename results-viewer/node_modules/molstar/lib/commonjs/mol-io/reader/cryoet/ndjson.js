"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseCryoEtDataPortalNdjson = parseCryoEtDataPortalNdjson;
const mol_task_1 = require("../../../mol-task/index.js");
const tokenizer_1 = require("../common/text/tokenizer.js");
const result_1 = require("../result.js");
function isSupportedRecord(record) {
    return (record === null || record === void 0 ? void 0 : record.type) === 'orientedPoint' || (record === null || record === void 0 ? void 0 : record.type) === 'point';
}
async function parseInternal(data, ctx) {
    const tokenizer = (0, tokenizer_1.Tokenizer)(data);
    const records = [];
    let prevPosition = 0;
    while (tokenizer.tokenEnd < tokenizer.length) {
        if (tokenizer.position - prevPosition > 100000 && ctx.shouldUpdate) {
            prevPosition = tokenizer.position;
            await ctx.update({ current: tokenizer.position, max: tokenizer.length });
        }
        const line = tokenizer_1.Tokenizer.readLine(tokenizer).trim();
        if (!line)
            continue;
        const parsed = JSON.parse(line);
        if (isSupportedRecord(parsed)) {
            records.push(parsed);
        }
    }
    if (records.length === 0) {
        return result_1.ReaderResult.error('No readable CryoET Data Portal ndjson records were found.');
    }
    return result_1.ReaderResult.success({ records });
}
function parseCryoEtDataPortalNdjson(data) {
    return mol_task_1.Task.create('Parse CryoET Data Portal ndjson', async (ctx) => {
        return await parseInternal(data, ctx);
    });
}
