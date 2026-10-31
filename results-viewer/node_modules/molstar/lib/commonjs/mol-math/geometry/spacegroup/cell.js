"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Cell = Cell;
const linear_algebra_1 = require("../../linear-algebra.js");
const misc_1 = require("../../misc.js");
function Cell() {
    return Cell.empty();
}
(function (Cell) {
    function create(size, anglesInRadians, order = 1) {
        const alpha = anglesInRadians[0];
        const beta = anglesInRadians[1];
        const gamma = anglesInRadians[2];
        const ca = Math.cos(alpha), cb = Math.cos(beta), cg = Math.cos(gamma);
        const volume = size[0] * size[1] * size[2] * Math.sqrt(1.0 - ca * ca - cb * cb - cg * cg + 2.0 * ca * cb * cg);
        const xScale = size[0], yScale = size[1], zScale = size[2];
        const z1 = cb;
        const z2 = (ca - cb * cg) / Math.sin(gamma);
        const z3 = Math.sqrt(1.0 - z1 * z1 - z2 * z2);
        const x = [xScale, 0.0, 0.0];
        const y = [cg * yScale, Math.sin(gamma) * yScale, 0.0];
        const z = [z1 * zScale, z2 * zScale, z3 * zScale];
        const fromFractional = linear_algebra_1.Mat4.ofRows([
            [x[0], y[0], z[0], 0],
            [0, y[1], z[1], 0],
            [0, 0, z[2], 0],
            [0, 0, 0, 1.0]
        ]);
        const toFractional = linear_algebra_1.Mat4.invert(linear_algebra_1.Mat4.zero(), fromFractional);
        return { size, anglesInRadians, volume, order, toFractional, fromFractional };
    }
    Cell.create = create;
    function empty() {
        return create((0, linear_algebra_1.Vec3)(), (0, linear_algebra_1.Vec3)());
    }
    Cell.empty = empty;
    function fromBasis(x, y, z) {
        const a = linear_algebra_1.Vec3.magnitude(x);
        const b = linear_algebra_1.Vec3.magnitude(y);
        const c = linear_algebra_1.Vec3.magnitude(z);
        const alpha = Math.acos(linear_algebra_1.Vec3.dot(y, z) / (b * c));
        const beta = Math.acos(linear_algebra_1.Vec3.dot(x, z) / (a * c));
        const gamma = Math.acos(linear_algebra_1.Vec3.dot(x, y) / (a * b));
        if (a <= 0 || b <= 0 || c <= 0 || alpha >= Math.PI || beta >= Math.PI || gamma >= Math.PI) {
            return empty();
        }
        else {
            return create(linear_algebra_1.Vec3.create(a, b, c), linear_algebra_1.Vec3.create(alpha, beta, gamma));
        }
    }
    Cell.fromBasis = fromBasis;
    /** Human readable dimensions and angles, prefixed by `title` */
    function getLabel(cell, title = 'Unit Cell') {
        const { size, anglesInRadians } = cell;
        const a = size[0].toFixed(2);
        const b = size[1].toFixed(2);
        const c = size[2].toFixed(2);
        const alpha = (0, misc_1.radToDeg)(anglesInRadians[0]).toFixed(2);
        const beta = (0, misc_1.radToDeg)(anglesInRadians[1]).toFixed(2);
        const gamma = (0, misc_1.radToDeg)(anglesInRadians[2]).toFixed(2);
        return [
            title,
            `${a}\u00D7${b}\u00D7${c} \u212B`,
            `\u03b1=${alpha}\u00B0 \u03b2=${beta}\u00B0 \u03b3=${gamma}\u00B0`
        ].join(' | ');
    }
    Cell.getLabel = getLabel;
})(Cell || (exports.Cell = Cell = {}));
