"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createShapeTargetGeometry = createShapeTargetGeometry;
/**
 * The geometry for a shape target is the shape's own (pre-built) geometry, e.g. the
 * `Mesh` produced from an OBJ file. It is instanced at each particle position.
 */
function createShapeTargetGeometry(shape, _existing) {
    return shape.geometry;
}
