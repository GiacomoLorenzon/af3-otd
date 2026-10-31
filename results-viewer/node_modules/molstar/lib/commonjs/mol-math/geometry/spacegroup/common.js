"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TetragonalCenteringBasisop = exports.AxisPermutations = void 0;
exports.wrap01 = wrap01;
exports.transformOperators = transformOperators;
exports.seitz = seitz;
exports.coordinateExpressionToOperator = coordinateExpressionToOperator;
exports.closeGroup = closeGroup;
exports.transformTetragonalCentering = transformTetragonalCentering;
const linear_algebra_1 = require("../../linear-algebra.js");
/**
 * Wraps a fractional coordinate into the `[0, 1)` interval, snapping to the
 * nearest 1/12th to avoid floating-point drift accumulating (crystallographic
 * translations are always simple fractions like 1/2, 1/3, 1/4, 1/6).
 */
function wrap01(x) {
    let v = x % 1;
    if (v < 0)
        v += 1;
    const snapped = Math.round(v * 12) / 12;
    return Math.abs(snapped - 1) < 1e-6 ? 0 : snapped;
}
/**
 * Applies a change-of-basis (conjugation `P⁻¹ · W · P`) to a set of
 * symmetry operators, re-expressing them in the new basis described by `P`
 * (whose columns are the new basis vectors expressed in the old basis).
 * Works for any invertible `P`, including non-unimodular ones (e.g. the
 * tetragonal centering transform, determinant 2).
 */
function transformOperators(operators, P) {
    const Pinv = (0, linear_algebra_1.Mat4)();
    if (!linear_algebra_1.Mat4.tryInvert(Pinv, P))
        throw new Error('non-invertible setting transform');
    const out = [];
    for (const op of operators) {
        const tmp = linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), op, P);
        const res = linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), Pinv, tmp);
        res[12] = wrap01(res[12]);
        res[13] = wrap01(res[13]);
        res[14] = wrap01(res[14]);
        out.push(res);
    }
    return out;
}
/**
 * Builds a fractional-space Seitz operator (`Mat4`) from a 3x3 rotation given
 * as rows together with a translation vector.
 */
function seitz(rot, tran) {
    return linear_algebra_1.Mat4.ofRows([
        [rot[0][0], rot[0][1], rot[0][2], tran[0]],
        [rot[1][0], rot[1][1], rot[1][2], tran[1]],
        [rot[2][0], rot[2][1], rot[2][2], tran[2]],
        [0, 0, 0, 1],
    ]);
}
function parseFraction(s) {
    const slashIndex = s.indexOf('/');
    if (slashIndex < 0)
        return parseFloat(s);
    return parseFloat(s.slice(0, slashIndex)) / parseFloat(s.slice(slashIndex + 1));
}
/** Parses a single signed affine coordinate expression, e.g. `'-x+y-1/2'` or `'x-y'`. */
function parseAffineExpression(expr) {
    const cleaned = expr.replace(/\s+/g, '');
    const signed = cleaned[0] === '+' || cleaned[0] === '-' ? cleaned : `+${cleaned}`;
    const terms = signed.match(/[+-][^+-]+/g);
    if (!terms)
        throw new Error(`empty coordinate expression '${expr}'`);
    const coeffs = [0, 0, 0];
    let translation = 0;
    for (const term of terms) {
        const sign = term[0] === '-' ? -1 : 1;
        const body = term.slice(1);
        const axisIndex = 'xyz'.indexOf(body.toLowerCase());
        if (axisIndex >= 0)
            coeffs[axisIndex] += sign;
        else
            translation += sign * parseFraction(body);
    }
    return { coeffs, translation };
}
/**
 * Parses a CCP4/ITA `basisop`-style affine coordinate triplet (e.g.
 * `'x,y,z'`, `'-x+1/2,y,-z+1/2'`, `'z,x,y'`) into a fractional-space `Mat4`.
 * Coefficients of `x`/`y`/`z` are always ±1 in this notation.
 */
function coordinateExpressionToOperator(triplet) {
    const parts = triplet.split(',');
    if (parts.length !== 3)
        throw new Error(`expected 3 comma-separated coordinates in '${triplet}'`);
    const rows = parts.map(parseAffineExpression);
    return seitz(rows.map(r => r.coeffs), rows.map(r => r.translation));
}
/**
 * Common denominator for translation parts during group generation. 24 keeps
 * every crystallographic fraction (1/2, 1/3, 1/4, 1/6, 1/8) exact.
 */
const GroupDenominator = 24;
function snapFraction(x) {
    let v = x % 1;
    if (v < 0)
        v += 1;
    return (Math.round(v * GroupDenominator) % GroupDenominator) / GroupDenominator;
}
function wrapTranslation(op) {
    const m = linear_algebra_1.Mat4.clone(op);
    m[12] = snapFraction(m[12]);
    m[13] = snapFraction(m[13]);
    m[14] = snapFraction(m[14]);
    return m;
}
function operatorKey(op) {
    const parts = [];
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10])
        parts.push(Math.round(op[i]));
    for (const i of [12, 13, 14]) {
        let v = op[i] % 1;
        if (v < 0)
            v += 1;
        parts.push(Math.round(v * GroupDenominator) % GroupDenominator);
    }
    return parts.join(',');
}
/**
 * Closes a set of generator operators into the full group by repeated
 * multiplication (orbit of the identity), wrapping translations into `[0, 1)`
 * at 1/24 resolution. Throws if the group exceeds `maxOrder` (which indicates
 * bad or inconsistent generators).
 */
function closeGroup(generators, maxOrder = 1024) {
    const identity = linear_algebra_1.Mat4.identity();
    const result = [identity];
    const seen = new Set([operatorKey(identity)]);
    const gens = generators.map(wrapTranslation);
    for (let i = 0; i < result.length; i++) {
        for (const g of gens) {
            const prod = wrapTranslation(linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), result[i], g));
            const key = operatorKey(prod);
            if (!seen.has(key)) {
                seen.add(key);
                result.push(prod);
                if (result.length > maxOrder)
                    throw new Error('closeGroup: too many elements - bad generators');
            }
        }
    }
    return result;
}
/**
 * The six standard axis settings of the monoclinic and orthorhombic space
 * groups (ITfC Vol. A Table 1.5.4.4), expressed as xyz-style `basisop`
 * coordinate expressions rather than the classic basis-vector notation
 * (`'abc'`, `'ba-c'`, ...) - e.g. `'y,x,-z'` is the `'ba-c'` setting. A
 * non-default axis setting's symmetry operators are obtained by conjugating
 * the canonical (setting `'x,y,z'`) operators with the matching `matrix`
 * (see `createWithSetting` + `transformOperators`) - this is standard ITA
 * data, independent of any particular file format's setting-numbering
 * convention.
 */
exports.AxisPermutations = [
    'x,y,z',
    'y,x,-z',
    'y,z,x',
    'z,y,-x',
    'z,x,y',
    'x,z,-y',
].map(basisop => ({ basisop, matrix: coordinateExpressionToOperator(basisop) }));
/**
 * Standard ITA change-of-basis `basisop` for the doubled-cell "C"/"F"
 * description of a primitive tetragonal lattice (det = 2): `'x+y,-x+y,z'`
 * (a general linear combination, not a pure axis permutation - so it isn't
 * one of the six `AxisPermutations` entries).
 */
exports.TetragonalCenteringBasisop = 'x+y,-x+y,z';
/** a'=a-b, b'=a+b, c'=c: the doubled-cell "C" description of a primitive tetragonal lattice (det = 2). */
const TetragonalCentering = coordinateExpressionToOperator(exports.TetragonalCenteringBasisop);
/** Doubled-cell "C"/"F"-centered description of a primitive tetragonal group (setting 2 only). */
function transformTetragonalCentering(baseOperators) {
    const transformed = transformOperators(baseOperators, TetragonalCentering);
    const out = transformed.slice();
    for (const op of transformed) {
        const copy = linear_algebra_1.Mat4.clone(op);
        copy[12] = wrap01(copy[12] + 0.5);
        copy[13] = wrap01(copy[13] + 0.5);
        out.push(copy);
    }
    return out;
}
