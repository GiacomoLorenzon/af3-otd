"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpacegroupName = exports.SpacegroupNameToNumberMap = exports.SpacegroupEntryByNumber = exports.SpacegroupEntryByName = exports.SpacegroupData = void 0;
exports.findSpacegroupEntry = findSpacegroupEntry;
exports.getSpacegroupNumber = getSpacegroupNumber;
exports.getHallSymbol = getHallSymbol;
exports.pointGroupOrder = pointGroupOrder;
exports.orderForEntry = orderForEntry;
exports.operatorsForEntry = operatorsForEntry;
const linear_algebra_1 = require("../../linear-algebra.js");
const common_1 = require("./common.js");
const notation_1 = require("./notation.js");
const syminfo_1 = require("./syminfo.js");
exports.SpacegroupData = syminfo_1.RawSpacegroupData.map(([itaNumber, ccp4Number, names, hall, basisop]) => ({ itaNumber, ccp4Number, names, hall, basisop }));
const EntriesByItaNumber = (function () {
    const map = new Map();
    for (const entry of exports.SpacegroupData) {
        const list = map.get(entry.itaNumber);
        if (list)
            list.push(entry);
        else
            map.set(entry.itaNumber, [entry]);
    }
    return map;
}());
/** Maps a Hermann-Mauguin name (canonical or alias) to its `SpacegroupEntry`. */
exports.SpacegroupEntryByName = (function () {
    const map = new Map();
    // Two passes so a name shared between a CCP4-numbered setting and a
    // non-numbered alternate (this happens for the ~14 origin-choice-1/2
    // spacegroups, whose base Hermann-Mauguin name doesn't distinguish origin
    // choice) always resolves to the numbered one, exactly matching this
    // table's pre-`syminfo.lib` behavior.
    for (const entry of exports.SpacegroupData) {
        if (entry.ccp4Number === 0)
            continue;
        for (const name of entry.names)
            map.set(name, entry);
    }
    for (const entry of exports.SpacegroupData) {
        if (entry.ccp4Number !== 0)
            continue;
        for (const name of entry.names)
            if (!map.has(name))
                map.set(name, entry);
    }
    return map;
}());
/** Maps a CCP4-style spacegroup number to its `SpacegroupEntry` (only the ~268 numbered settings). */
exports.SpacegroupEntryByNumber = (function () {
    const map = new Map();
    for (const entry of exports.SpacegroupData) {
        if (entry.ccp4Number !== 0)
            map.set(entry.ccp4Number, entry);
    }
    return map;
}());
/** Resolves a Hermann-Mauguin name or CCP4-style number to its `SpacegroupEntry`, or `undefined` if unknown. */
function findSpacegroupEntry(nameOrNumber) {
    return typeof nameOrNumber === 'number'
        ? exports.SpacegroupEntryByNumber.get(nameOrNumber)
        : exports.SpacegroupEntryByName.get(nameOrNumber);
}
/** Maps a Hermann-Mauguin name (canonical or alias) to its spacegroup number. */
exports.SpacegroupNameToNumberMap = (function () {
    const map = Object.create(null);
    for (const entry of exports.SpacegroupData) {
        if (entry.ccp4Number === 0)
            continue;
        for (const name of entry.names)
            map[name] = entry.ccp4Number;
    }
    return map;
}());
/** Maps a CCP4-style spacegroup number to its canonical Hermann-Mauguin name. */
exports.SpacegroupName = (function () {
    const names = Object.create(null);
    for (const [num, entry] of exports.SpacegroupEntryByNumber)
        names[num] = entry.names[0];
    return names;
}());
/**
 * Returns the spacegroup number for a name or number - `-1` if unknown.
 * Numeric input is only resolved against the ~268 CCP4-style numbers (exact
 * match, same as before this table gained the extra `syminfo.lib` settings).
 * A NAME may resolve to a setting without its own CCP4-style number, in
 * which case its ITA number is returned instead (not unique across the
 * several such alternate settings that can share one ITA number, but a
 * strictly more useful result than "unknown").
 */
function getSpacegroupNumber(nameOrNumber) {
    const entry = findSpacegroupEntry(nameOrNumber);
    return entry ? (entry.ccp4Number !== 0 ? entry.ccp4Number : entry.itaNumber) : -1;
}
/**
 * Returns the Hall symbol for a CCP4-style spacegroup number (e.g. 1146), or
 * `undefined` if the number is unknown. Together with `operatorsFromHall`
 * this generates the full operator set from the symbol alone - but only for
 * the ~268 CCP4-numbered settings; use `operatorsForEntry` for any
 * `SpacegroupEntry`, numbered or not.
 */
function getHallSymbol(spacegroupNumber) {
    var _a;
    return (_a = exports.SpacegroupEntryByNumber.get(spacegroupNumber)) === null || _a === void 0 ? void 0 : _a.hall;
}
/**
 * `[first ITA number, point group order]` pairs, ascending - each pair covers
 * the ITA numbers up to (excluding) the next pair's first number.
 */
const PointGroupOrderRanges = [
    [1, 1], [2, 2], [10, 4], [47, 8], // triclinic, monoclinic, orthorhombic
    [75, 4], [83, 8], [123, 16], // tetragonal
    [143, 3], [147, 6], [162, 12], // trigonal
    [168, 6], [175, 12], [191, 24], // hexagonal
    [195, 12], [200, 24], [221, 48], // cubic
];
const PointGroupOrderByItaNumber = (function () {
    const orders = new Uint8Array(231);
    for (let i = 0; i < PointGroupOrderRanges.length; i++) {
        const [start, order] = PointGroupOrderRanges[i];
        const end = i + 1 < PointGroupOrderRanges.length ? PointGroupOrderRanges[i + 1][0] : orders.length;
        for (let n = start; n < end; n++)
            orders[n] = order;
    }
    return orders;
}());
/**
 * Order of the point group (crystal class) an ITA spacegroup number belongs
 * to, i.e. the number of distinct rotation parts among its operators.
 */
function pointGroupOrder(itaNumber) {
    var _a;
    return (_a = PointGroupOrderByItaNumber[itaNumber]) !== null && _a !== void 0 ? _a : 0;
}
/**
 * Number of symmetry operators of an entry (the multiplicity of the general
 * position) - its point group order times its lattice centering count. Both
 * are table lookups, so unlike `operatorsForEntry(entry).length` this builds
 * no matrices.
 */
function orderForEntry(entry) {
    // the Hall symbol's lattice letter, unlike the Hermann-Mauguin name's, is
    // 'P' for a rhombohedral-axes description of an R spacegroup
    const hall = entry.hall.trim();
    const latticeLetter = hall[0] === '-' ? hall.slice(1).trim()[0] : hall[0];
    return pointGroupOrder(entry.itaNumber) * (0, notation_1.centringVectors)(latticeLetter).length;
}
const OperatorsByEntryCache = new Map();
/**
 * Resolves the full operator set for any `SpacegroupEntry`, numbered or not.
 * For entries with a directly-parseable Hall symbol (true for all
 * CCP4-numbered entries, since their Hall symbols are independently crafted
 * to avoid a change-of-basis suffix) this is just `operatorsFromHall(entry.hall)`.
 * Otherwise (most non-numbered `syminfo.lib` settings), operators are derived
 * by finding a sibling setting (same `itaNumber`) with a resolvable Hall
 * symbol, "undoing" that sibling's own `basisop` to get back to the common
 * canonical frame, then re-applying this entry's own `basisop`. Memoized per
 * entry (entries are stable singleton objects from `SpacegroupData`).
 */
function operatorsForEntry(entry) {
    var _a;
    const cached = OperatorsByEntryCache.get(entry);
    if (cached)
        return cached;
    let operators;
    if (!(0, notation_1.hasLongFormChangeOfBasis)(entry.hall)) {
        operators = (0, notation_1.operatorsFromHall)(entry.hall);
    }
    else {
        const siblings = (_a = EntriesByItaNumber.get(entry.itaNumber)) !== null && _a !== void 0 ? _a : [];
        const anchor = siblings.find(e => e !== entry && !(0, notation_1.hasLongFormChangeOfBasis)(e.hall));
        if (!anchor)
            throw new Error(`operatorsForEntry: no resolvable Hall symbol among ITA ${entry.itaNumber}'s settings`);
        const anchorOps = (0, notation_1.operatorsFromHall)(anchor.hall);
        const anchorP = (0, common_1.coordinateExpressionToOperator)(anchor.basisop);
        // Undo the anchor's own basisop to get back to the common frame that
        // every basisop in this ITA-number group is expressed relative to.
        const canonicalOps = (0, common_1.transformOperators)(anchorOps, anchorP);
        const P = (0, common_1.coordinateExpressionToOperator)(entry.basisop);
        const Pinv = linear_algebra_1.Mat4.invert((0, linear_algebra_1.Mat4)(), P);
        if (!Pinv)
            throw new Error(`operatorsForEntry: non-invertible basisop '${entry.basisop}'`);
        operators = (0, common_1.transformOperators)(canonicalOps, Pinv);
    }
    OperatorsByEntryCache.set(entry, operators);
    return operators;
}
