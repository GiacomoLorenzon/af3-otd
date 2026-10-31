"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSphere = getSphere;
exports.getSphereSubset = getSphereSubset;
exports.addSphere = addSphere;
exports.addSphereSubset = addSphereSubset;
const linear_algebra_1 = require("../../../../mol-math/linear-algebra.js");
const sphere_1 = require("../../../primitive/sphere.js");
const mesh_builder_1 = require("../mesh-builder.js");
/** Full sphere stored on key `detail`; sphere subsets (ring and caps) stored on keys `-2*detail - 1` and `-2*detail - 2` */
const sphereCache = new Map();
const tmpSphereMat = linear_algebra_1.Mat4.identity();
function setSphereMat(m, center, radius) {
    return linear_algebra_1.Mat4.scaleUniformly(m, linear_algebra_1.Mat4.fromTranslation(m, center), radius);
}
function getSphere(detail) {
    let sphere = sphereCache.get(detail);
    if (sphere === undefined) {
        sphere = (0, sphere_1.Sphere)(detail);
        sphereCache.set(detail, sphere);
    }
    return sphere;
}
function getSphereSubset(detail, subset) {
    const cacheKey = -2 * detail + (subset === 'ring' ? -1 : -2);
    let sphere = sphereCache.get(cacheKey);
    if (sphere === undefined) {
        sphere = (0, sphere_1.Sphere)(detail, { subset });
        sphereCache.set(cacheKey, sphere);
    }
    return sphere;
}
function addSphere(state, center, radius, detail) {
    mesh_builder_1.MeshBuilder.addPrimitive(state, setSphereMat(tmpSphereMat, center, radius), getSphere(detail));
}
function addSphereSubset(state, center, radius, detail, subset) {
    mesh_builder_1.MeshBuilder.addPrimitive(state, setSphereMat(tmpSphereMat, center, radius), getSphereSubset(detail, subset));
}
