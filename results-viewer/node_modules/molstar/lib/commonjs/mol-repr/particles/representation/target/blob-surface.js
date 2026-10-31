"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createBlobSurfaceTargetGeometry = createBlobSurfaceTargetGeometry;
exports.blobSurfaceTargetGeometryPropsChanged = blobSurfaceTargetGeometryPropsChanged;
const mesh_1 = require("../../../../mol-geo/geometry/mesh/mesh.js");
const algorithm_1 = require("../../../../mol-geo/util/marching-cubes/algorithm.js");
const geometry_1 = require("../../../../mol-math/geometry.js");
const value_cell_1 = require("../../../../mol-util/value-cell.js");
const blob_surface_1 = require("../../../structure/visual/util/blob-surface.js");
const structure_1 = require("./structure.js");
/**
 * The geometry for a blob surface target is a coarse surface of the target's elements, built by
 * fitting a small number of blobs to them and polygonizing their union.
 */
async function createBlobSurfaceTargetGeometry(ctx, target, theme, props, existing) {
    const { blobSize, blobMethod, resolution, adjustResolution, blobShape, radiusOffset, smoothness } = props;
    const sizeTheme = (0, structure_1.getStructureTargetSizeTheme)(theme);
    const { transform, field, idField, radiusFactor, maxRadius } = await (0, blob_surface_1.computeStructureBlobSurface)(target, sizeTheme, {
        ...blob_surface_1.DefaultBlobDensityProps,
        blobSize, blobMethod, resolution, adjustResolution, blobShape, radiusOffset, smoothness,
    }).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const surface = await (0, algorithm_1.computeMarchingCubesMesh)({ isoLevel, scalarField: field, idField }, existing).runAsChild(ctx.runtime);
    mesh_1.Mesh.transform(surface, transform);
    if (ctx.webgl && !ctx.webgl.isWebGL2) {
        mesh_1.Mesh.uniformTriangleGroup(surface);
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, false);
    }
    else {
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, true);
    }
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    surface.setBoundingSphere(geometry_1.Sphere3D.expand((0, geometry_1.Sphere3D)(), target.boundary.sphere, maxRadius + extraRadius));
    return surface;
}
/** Whether the blob surface geometry must be rebuilt because relevant props changed. */
function blobSurfaceTargetGeometryPropsChanged(oldProps, newProps) {
    return (newProps.blobSize !== oldProps.blobSize ||
        newProps.blobMethod.name !== oldProps.blobMethod.name ||
        (newProps.blobMethod.name === 'clustering' && oldProps.blobMethod.name === 'clustering' &&
            newProps.blobMethod.params.iterations !== oldProps.blobMethod.params.iterations) ||
        newProps.resolution !== oldProps.resolution ||
        newProps.adjustResolution !== oldProps.adjustResolution ||
        newProps.blobShape.name !== oldProps.blobShape.name ||
        (newProps.blobShape.name === 'sphericalHarmonics' && oldProps.blobShape.name === 'sphericalHarmonics' &&
            (newProps.blobShape.params.degree !== oldProps.blobShape.params.degree ||
                newProps.blobShape.params.regularization !== oldProps.blobShape.params.regularization)) ||
        newProps.radiusOffset !== oldProps.radiusOffset ||
        newProps.smoothness !== oldProps.smoothness);
}
