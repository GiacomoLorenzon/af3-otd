"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDynamoTbl = parseDynamoTbl;
const mol_task_1 = require("../../../mol-task/index.js");
const data_model_1 = require("../cif/data-model.js");
const schema_1 = require("../cif/schema.js");
const tokenizer_1 = require("../common/text/tokenizer.js");
const result_1 = require("../result.js");
const schema_2 = require("./schema.js");
const RequiredColumnCount = 26;
/**
 * Dynamo TBL column layout: 1-based column number per Dynamo spec maps to the
 * 0-based source-token index used by the parser. Column numbers 33, 38, 39,
 * and 40 are intentionally absent from the Dynamo spec.
 */
const DynamoTblColumns = [
    { index: 0, name: 'tag' },
    { index: 1, name: 'aligned' },
    { index: 2, name: 'averaged' },
    { index: 3, name: 'dx' },
    { index: 4, name: 'dy' },
    { index: 5, name: 'dz' },
    { index: 6, name: 'tdrot' },
    { index: 7, name: 'tilt' },
    { index: 8, name: 'narot' },
    { index: 9, name: 'cc' },
    { index: 10, name: 'cc2' },
    { index: 11, name: 'cpu' },
    { index: 12, name: 'ftype' },
    { index: 13, name: 'ymintilt' },
    { index: 14, name: 'ymaxtilt' },
    { index: 15, name: 'xmintilt' },
    { index: 16, name: 'xmaxtilt' },
    { index: 17, name: 'fs1' },
    { index: 18, name: 'fs2' },
    { index: 19, name: 'tomo' },
    { index: 20, name: 'reg' },
    { index: 21, name: 'class' },
    { index: 22, name: 'annotation' },
    { index: 23, name: 'x' },
    { index: 24, name: 'y' },
    { index: 25, name: 'z' },
    { index: 26, name: 'dshift' },
    { index: 27, name: 'daxis' },
    { index: 28, name: 'dnarot' },
    { index: 29, name: 'dcc' },
    { index: 30, name: 'otag' },
    { index: 31, name: 'npar' },
    { index: 33, name: 'ref' },
    { index: 34, name: 'sref' },
    { index: 35, name: 'apix' },
    { index: 36, name: 'def' },
    { index: 40, name: 'eig1' },
    { index: 41, name: 'eig2' },
];
async function parseInternal(data, ctx) {
    const tokenizer = (0, tokenizer_1.Tokenizer)(data);
    const warnings = [];
    let skippedRows = 0;
    let prevPosition = 0;
    let rowCount = 0;
    let expectedTokenCount = -1;
    // One Tokens builder per spec column. Each parsed row appends one
    // (start, end) pair to every column; columns absent (i.e. column index
    // beyond the row's token count) get an empty (0, 0) range so that
    // CifField.ofTokens reports them as ValueKinds.NotPresent.
    const sizeHint = Math.max(10, (data.length / 80) | 0);
    const columnTokens = DynamoTblColumns.map(() => tokenizer_1.TokenBuilder.create(data, sizeHint));
    // Reverse map: token index in a row -> index into DynamoTblColumns (or -1).
    const maxColumnIndex = DynamoTblColumns[DynamoTblColumns.length - 1].index;
    const tokenIndexToColumn = new Int32Array(maxColumnIndex + 1);
    for (let i = 0; i < tokenIndexToColumn.length; ++i)
        tokenIndexToColumn[i] = -1;
    for (let i = 0; i < DynamoTblColumns.length; ++i)
        tokenIndexToColumn[DynamoTblColumns[i].index] = i;
    while (tokenizer.position < tokenizer.length) {
        if (tokenizer.position - prevPosition > 100000 && ctx.shouldUpdate) {
            prevPosition = tokenizer.position;
            await ctx.update({ current: tokenizer.position, max: tokenizer.length });
        }
        // Read the next line.
        tokenizer_1.Tokenizer.markStart(tokenizer);
        tokenizer_1.Tokenizer.eatLine(tokenizer);
        const lineStart = tokenizer.tokenStart;
        const lineEnd = tokenizer.tokenEnd;
        if (lineStart >= lineEnd)
            continue;
        // Skip leading whitespace and detect empty/comment lines.
        let i = lineStart;
        while (i < lineEnd) {
            const c = data.charCodeAt(i);
            if (c !== 9 && c !== 32)
                break;
            i++;
        }
        if (i >= lineEnd)
            continue;
        const firstChar = data.charCodeAt(i);
        if (firstChar === 35 /* # */ || firstChar === 37 /* % */ || firstChar === 59 /* ; */)
            continue;
        // Scan whitespace-separated tokens within the line, dispatching each
        // directly to its target column if any.
        let tokenCount = 0;
        while (i < lineEnd) {
            let c = data.charCodeAt(i);
            while (i < lineEnd && (c === 9 || c === 32)) {
                i++;
                c = data.charCodeAt(i);
            }
            if (i >= lineEnd)
                break;
            const ts = i;
            while (i < lineEnd) {
                const cc = data.charCodeAt(i);
                if (cc === 9 || cc === 32)
                    break;
                i++;
            }
            if (tokenCount <= maxColumnIndex) {
                const colIdx = tokenIndexToColumn[tokenCount];
                if (colIdx >= 0)
                    tokenizer_1.TokenBuilder.add(columnTokens[colIdx], ts, i);
            }
            tokenCount++;
        }
        if (expectedTokenCount === -1) {
            if (tokenCount < RequiredColumnCount) {
                skippedRows += 1;
                continue;
            }
            expectedTokenCount = tokenCount;
        }
        else if (tokenCount !== expectedTokenCount) {
            throw new Error(`Inconsistent Dynamo TBL row width: expected ${expectedTokenCount} columns, got ${tokenCount}.`);
        }
        // Pad columns whose token index lies beyond the actual row width.
        for (let c = 0; c < DynamoTblColumns.length; ++c) {
            if (DynamoTblColumns[c].index >= tokenCount) {
                tokenizer_1.TokenBuilder.add(columnTokens[c], 0, 0);
            }
        }
        rowCount++;
    }
    if (rowCount === 0) {
        return result_1.ReaderResult.error('No readable Dynamo table rows were found.');
    }
    if (skippedRows > 0) {
        warnings.push(`Skipped ${skippedRows} Dynamo row${skippedRows === 1 ? '' : 's'} that were incomplete.`);
    }
    const cifFields = {};
    const fieldNames = [];
    for (let c = 0; c < DynamoTblColumns.length; ++c) {
        const name = DynamoTblColumns[c].name;
        cifFields[name] = data_model_1.CifField.ofTokens(columnTokens[c]);
        fieldNames.push(name);
    }
    const category = data_model_1.CifCategory.ofFields('dynamo_tbl', cifFields);
    const fields = (0, schema_1.toTable)(schema_2.DynamoTblSchema, category);
    return result_1.ReaderResult.success({
        rowCount,
        fieldNames,
        fields,
    }, warnings);
}
function parseDynamoTbl(data) {
    return mol_task_1.Task.create('Parse Dynamo TBL', async (ctx) => {
        return await parseInternal(data, ctx);
    });
}
