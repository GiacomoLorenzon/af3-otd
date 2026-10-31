"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSyminfoLib = parseSyminfoLib;
exports.stripSettingQualifier = stripSettingQualifier;
function requiredField(block, number, re, fieldName) {
    const m = block.match(re);
    if (!m)
        throw new Error(`syminfo.lib block (number ${number}) missing '${fieldName}' field`);
    return m[1];
}
function quotedTokens(line) {
    if (!line)
        return [];
    const tokens = [];
    const tokenRe = /'([^']*)'/g;
    let tokenMatch;
    while ((tokenMatch = tokenRe.exec(line))) {
        const token = tokenMatch[1].trim();
        if (token)
            tokens.push(token);
    }
    return tokens;
}
/** Parses the raw CCP4 `syminfo.lib` text (`data/sym/syminfo.lib`) into `SyminfoEntry` records. */
function parseSyminfoLib(raw) {
    var _a, _b, _c;
    const entries = [];
    // Anchored to whole lines: the file's header comment also mentions
    // "begin_spacegroup / end_spacegroup records" in prose, which an
    // unanchored match would (wrongly) treat as a tiny nested block.
    const blockRe = /^begin_spacegroup$([\s\S]*?)^end_spacegroup$/gm;
    let blockMatch;
    while ((blockMatch = blockRe.exec(raw))) {
        const block = blockMatch[1];
        const number = parseInt(requiredField(block, '?', /^number\s+(\d+)/m, 'number'), 10);
        const basisop = requiredField(block, number, /^basisop\s+(.+)$/m, 'basisop').trim();
        const ccp4 = parseInt(requiredField(block, number, /^symbol ccp4\s+(\d+)/m, 'symbol ccp4'), 10);
        const hall = requiredField(block, number, /^symbol Hall\s+'([^']*)'/m, 'symbol Hall').trim();
        const xHM = (_b = quotedTokens((_a = block.match(/^symbol xHM\s+(.*)$/m)) === null || _a === void 0 ? void 0 : _a[1])[0]) !== null && _b !== void 0 ? _b : '';
        const old = quotedTokens((_c = block.match(/^symbol old\s+(.*)$/m)) === null || _c === void 0 ? void 0 : _c[1]);
        const symops = Array.from(block.matchAll(/^symop\s+(.+)$/gm)).map(m => m[1].trim());
        const cenops = Array.from(block.matchAll(/^cenop\s+(.+)$/gm)).map(m => m[1].trim());
        if (!symops.length)
            throw new Error(`syminfo.lib block (number ${number}, ccp4 ${ccp4}) has no symop lines`);
        if (!cenops.length)
            throw new Error(`syminfo.lib block (number ${number}, ccp4 ${ccp4}) has no cenop lines`);
        entries.push({ number, ccp4, hall, xHM, basisop, old, symops, cenops });
    }
    return entries;
}
/** Strips a trailing ` :X` CCP4/ITA setting-qualifier suffix, e.g. `'R -3 :H'` -> `'R -3'`. */
function stripSettingQualifier(xHM) {
    const colon = xHM.indexOf(':');
    return (colon < 0 ? xHM : xHM.slice(0, colon)).trim();
}
