"use strict";
/**
 * Copyright (c) 2023-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergeUnitsWithSameOperator = mergeUnitsWithSameOperator;
exports.partitionUntransformedUnits = partitionUntransformedUnits;
const ordered_set_1 = require("../../../../mol-data/int/ordered-set.js");
const sorted_array_1 = require("../../../../mol-data/int/sorted-array.js");
const grid_1 = require("../../../../mol-math/geometry/lookup3d/grid.js");
const box3d_1 = require("../../../../mol-math/geometry/primitives/box3d.js");
const sphere3d_1 = require("../../../../mol-math/geometry/primitives/sphere3d.js");
const vec3_1 = require("../../../../mol-math/linear-algebra/3d/vec3.js");
const unit_1 = require("../unit.js");
/**
 * Merge the elements of units from the same model that are known to share
 * the same symmetry operator into a single unit.
 */
function mergeUnitsWithSameOperator(units, id, invariantId) {
    const u = units[0];
    if (invariantId === undefined)
        invariantId = u.invariantId;
    let start = -1, end = -1;
    let elements = sorted_array_1.SortedArray.Empty;
    for (let i = 0, il = units.length; i < il; ++i) {
        const e = units[i].elements;
        if (sorted_array_1.SortedArray.isRange(e)) {
            if (end !== -1 && e[0] === end + 1) {
                // extend range
                end = e[e.length - 1];
            }
            else {
                if (end !== -1) {
                    // pending range
                    elements = sorted_array_1.SortedArray.union(elements, sorted_array_1.SortedArray.ofRange(start, end));
                }
                // new range
                start = e[0];
                end = e[e.length - 1];
            }
        }
        else {
            if (end !== -1) {
                // pending range
                elements = sorted_array_1.SortedArray.union(elements, sorted_array_1.SortedArray.ofRange(start, end));
                start = -1, end = -1;
            }
            elements = sorted_array_1.SortedArray.union(elements, e);
        }
    }
    if (end !== -1) {
        // pending range
        elements = sorted_array_1.SortedArray.union(elements, sorted_array_1.SortedArray.ofRange(start, end));
    }
    return unit_1.Unit.create(id, invariantId, 0, u.traits | unit_1.Unit.Trait.MultiChain, u.kind, u.model, u.conformation.operator, elements);
}
/**
 * Partition the untransformed units of the same model into a grid and merge
 * the units in each grid cell that share the same symmetry operator.
 */
function partitionUntransformedUnits(units, cellSize) {
    const unitCount = units.length;
    const mergedUnits = [];
    const box = box3d_1.Box3D.setEmpty((0, box3d_1.Box3D)());
    const x = new Float32Array(unitCount);
    const y = new Float32Array(unitCount);
    const z = new Float32Array(unitCount);
    const indices = ordered_set_1.OrderedSet.ofBounds(0, unitCount);
    for (let i = 0, il = unitCount; i < il; ++i) {
        const v = units[i].boundary.sphere.center;
        x[i] = v[0];
        y[i] = v[1];
        z[i] = v[2];
        box3d_1.Box3D.add(box, v);
    }
    box3d_1.Box3D.expand(box, box, vec3_1.Vec3.create(1, 1, 1));
    const positionData = { x, y, z, indices };
    const boundary = { box, sphere: sphere3d_1.Sphere3D.fromBox3D((0, sphere3d_1.Sphere3D)(), box) };
    const lookup = (0, grid_1.GridLookup3D)(positionData, boundary, vec3_1.Vec3.create(cellSize, cellSize, cellSize));
    const { array, offset, count } = lookup.buckets;
    for (let i = 0, il = offset.length; i < il; ++i) {
        const start = offset[i];
        const size = count[i];
        const cellUnits = [];
        for (let j = start, jl = start + size; j < jl; ++j) {
            cellUnits.push(units[array[j]]);
        }
        mergedUnits.push(mergeUnitsWithSameOperator(cellUnits, i));
    }
    return mergedUnits;
}
