"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.StructureBlobSurfaceWireframeParams = exports.BlobSurfaceWireframeParams = void 0;
exports.BlobSurfaceWireframeVisual = BlobSurfaceWireframeVisual;
exports.StructureBlobSurfaceWireframeVisual = StructureBlobSurfaceWireframeVisual;
const param_definition_1 = require("../../../mol-util/param-definition.js");
const lines_1 = require("../../../mol-geo/geometry/lines/lines.js");
const algorithm_1 = require("../../../mol-geo/util/marching-cubes/algorithm.js");
const units_visual_1 = require("../units-visual.js");
const complex_visual_1 = require("../complex-visual.js");
const element_1 = require("./util/element.js");
const blob_surface_1 = require("./util/blob-surface.js");
const geometry_1 = require("../../../mol-math/geometry.js");
const SharedParams = {
    ...blob_surface_1.BlobDensityParams,
    sizeFactor: param_definition_1.ParamDefinition.Numeric(3, { min: 0, max: 10, step: 0.1 }),
};
exports.BlobSurfaceWireframeParams = {
    ...units_visual_1.UnitsLinesParams,
    ...SharedParams,
};
exports.StructureBlobSurfaceWireframeParams = {
    ...complex_visual_1.ComplexLinesParams,
    ...SharedParams,
};
//
async function createBlobSurfaceWireframe(ctx, unit, structure, theme, props, lines) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await (0, blob_surface_1.computeUnitBlobSurface)(structure, unit, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const wireframe = await (0, algorithm_1.computeMarchingCubesLines)({ isoLevel, scalarField: field, idField }, lines).runAsChild(ctx.runtime);
    lines_1.Lines.transform(wireframe, transform);
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = geometry_1.Sphere3D.expand((0, geometry_1.Sphere3D)(), unit.boundary.sphere, maxRadius + extraRadius);
    wireframe.setBoundingSphere(sphere);
    return wireframe;
}
function BlobSurfaceWireframeVisual(materialId) {
    return (0, units_visual_1.UnitsLinesVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.BlobSurfaceWireframeParams),
        createGeometry: createBlobSurfaceWireframe,
        createLocationIterator: element_1.ElementIterator.fromGroup,
        getLoci: element_1.getElementLoci,
        eachLocation: element_1.eachElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = (0, blob_surface_1.shouldUpdateBlobGeometry)(newProps, currentProps);
        }
    }, materialId);
}
//
async function createStructureBlobSurfaceWireframe(ctx, structure, theme, props, lines) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await (0, blob_surface_1.computeStructureBlobSurface)(structure, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const wireframe = await (0, algorithm_1.computeMarchingCubesLines)({ isoLevel, scalarField: field, idField }, lines).runAsChild(ctx.runtime);
    lines_1.Lines.transform(wireframe, transform);
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = geometry_1.Sphere3D.expand((0, geometry_1.Sphere3D)(), structure.boundary.sphere, maxRadius + extraRadius);
    wireframe.setBoundingSphere(sphere);
    return wireframe;
}
function StructureBlobSurfaceWireframeVisual(materialId) {
    return (0, complex_visual_1.ComplexLinesVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.StructureBlobSurfaceWireframeParams),
        createGeometry: createStructureBlobSurfaceWireframe,
        createLocationIterator: element_1.ElementIterator.fromStructure,
        getLoci: element_1.getSerialElementLoci,
        eachLocation: element_1.eachSerialElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = (0, blob_surface_1.shouldUpdateBlobGeometry)(newProps, currentProps);
        }
    }, materialId);
}
