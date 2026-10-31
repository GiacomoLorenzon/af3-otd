"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.StructureBlobSurfaceMeshParams = exports.BlobSurfaceMeshParams = void 0;
exports.BlobSurfaceMeshVisual = BlobSurfaceMeshVisual;
exports.StructureBlobSurfaceMeshVisual = StructureBlobSurfaceMeshVisual;
const param_definition_1 = require("../../../mol-util/param-definition.js");
const units_visual_1 = require("../units-visual.js");
const complex_visual_1 = require("../complex-visual.js");
const mesh_1 = require("../../../mol-geo/geometry/mesh/mesh.js");
const algorithm_1 = require("../../../mol-geo/util/marching-cubes/algorithm.js");
const element_1 = require("./util/element.js");
const blob_surface_1 = require("./util/blob-surface.js");
const geometry_1 = require("../../../mol-math/geometry.js");
const value_cell_1 = require("../../../mol-util/value-cell.js");
exports.BlobSurfaceMeshParams = {
    ...units_visual_1.UnitsMeshParams,
    ...blob_surface_1.BlobDensityParams,
};
exports.StructureBlobSurfaceMeshParams = {
    ...complex_visual_1.ComplexMeshParams,
    ...blob_surface_1.BlobDensityParams,
};
//
async function createBlobSurfaceMesh(ctx, unit, structure, theme, props, mesh) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await (0, blob_surface_1.computeUnitBlobSurface)(structure, unit, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const surface = await (0, algorithm_1.computeMarchingCubesMesh)({ isoLevel, scalarField: field, idField }, mesh).runAsChild(ctx.runtime);
    mesh_1.Mesh.transform(surface, transform);
    if (ctx.webgl && !ctx.webgl.isWebGL2) {
        mesh_1.Mesh.uniformTriangleGroup(surface);
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, false);
    }
    else {
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, true);
    }
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = geometry_1.Sphere3D.expand((0, geometry_1.Sphere3D)(), unit.boundary.sphere, maxRadius + extraRadius);
    surface.setBoundingSphere(sphere);
    return surface;
}
function BlobSurfaceMeshVisual(materialId) {
    return (0, units_visual_1.UnitsMeshVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.BlobSurfaceMeshParams),
        createGeometry: createBlobSurfaceMesh,
        createLocationIterator: element_1.ElementIterator.fromGroup,
        getLoci: element_1.getElementLoci,
        eachLocation: element_1.eachElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = (0, blob_surface_1.shouldUpdateBlobGeometry)(newProps, currentProps);
        }
    }, materialId);
}
//
async function createStructureBlobSurfaceMesh(ctx, structure, theme, props, mesh) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await (0, blob_surface_1.computeStructureBlobSurface)(structure, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const surface = await (0, algorithm_1.computeMarchingCubesMesh)({ isoLevel, scalarField: field, idField }, mesh).runAsChild(ctx.runtime);
    mesh_1.Mesh.transform(surface, transform);
    if (ctx.webgl && !ctx.webgl.isWebGL2) {
        mesh_1.Mesh.uniformTriangleGroup(surface);
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, false);
    }
    else {
        value_cell_1.ValueCell.updateIfChanged(surface.varyingGroup, true);
    }
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = geometry_1.Sphere3D.expand((0, geometry_1.Sphere3D)(), structure.boundary.sphere, maxRadius + extraRadius);
    surface.setBoundingSphere(sphere);
    return surface;
}
function StructureBlobSurfaceMeshVisual(materialId) {
    return (0, complex_visual_1.ComplexMeshVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.StructureBlobSurfaceMeshParams),
        createGeometry: createStructureBlobSurfaceMesh,
        createLocationIterator: element_1.ElementIterator.fromStructure,
        getLoci: element_1.getSerialElementLoci,
        eachLocation: element_1.eachSerialElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = (0, blob_surface_1.shouldUpdateBlobGeometry)(newProps, currentProps);
        }
    }, materialId);
}
