"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.sphereVertexCount = sphereVertexCount;
exports.Sphere = Sphere;
const icosahedron_1 = require("./icosahedron.js");
const polyhedron_1 = require("./polyhedron.js");
/** Calculate vertex count for subdived icosahedron */
function sphereVertexCount(detail) {
    return 10 * Math.pow(Math.pow(2, detail), 2) + 2;
}
/** Create sphere by subdividing an icosahedron */
function Sphere(detail, options) {
    const { vertices, indices } = (0, icosahedron_1.Icosahedron)({ subset: options === null || options === void 0 ? void 0 : options.subset });
    const sphere = (0, polyhedron_1.Polyhedron)(vertices, indices, { detail, radius: 1 });
    if ((options === null || options === void 0 ? void 0 : options.subset) !== undefined) {
        sphere.normals = sphere.vertices; // prevent ugly surface of sphere subsets when merged into a full sphere
    }
    return sphere;
}
