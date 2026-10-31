/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Task } from '../../../mol-task/index.js';
import { Tokenizer } from '../common/text/tokenizer.js';
import { ReaderResult as Result } from '../result.js';
function isSupportedRecord(record) {
    return (record === null || record === void 0 ? void 0 : record.type) === 'orientedPoint' || (record === null || record === void 0 ? void 0 : record.type) === 'point';
}
async function parseInternal(data, ctx) {
    const tokenizer = Tokenizer(data);
    const records = [];
    let prevPosition = 0;
    while (tokenizer.tokenEnd < tokenizer.length) {
        if (tokenizer.position - prevPosition > 100000 && ctx.shouldUpdate) {
            prevPosition = tokenizer.position;
            await ctx.update({ current: tokenizer.position, max: tokenizer.length });
        }
        const line = Tokenizer.readLine(tokenizer).trim();
        if (!line)
            continue;
        const parsed = JSON.parse(line);
        if (isSupportedRecord(parsed)) {
            records.push(parsed);
        }
    }
    if (records.length === 0) {
        return Result.error('No readable CryoET Data Portal ndjson records were found.');
    }
    return Result.success({ records });
}
export function parseCryoEtDataPortalNdjson(data) {
    return Task.create('Parse CryoET Data Portal ndjson', async (ctx) => {
        return await parseInternal(data, ctx);
    });
}
