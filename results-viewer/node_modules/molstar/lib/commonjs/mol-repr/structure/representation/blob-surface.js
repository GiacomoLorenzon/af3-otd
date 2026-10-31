"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlobSurfaceRepresentationProvider = exports.BlobSurfaceParams = void 0;
exports.getBlobSurfaceParams = getBlobSurfaceParams;
exports.BlobSurfaceRepresentation = BlobSurfaceRepresentation;
const blob_surface_mesh_1 = require("../visual/blob-surface-mesh.js");
const blob_surface_wireframe_1 = require("../visual/blob-surface-wireframe.js");
const units_representation_1 = require("../units-representation.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const representation_1 = require("../representation.js");
const representation_2 = require("../../../mol-repr/representation.js");
const base_1 = require("../../../mol-geo/geometry/base.js");
const BlobSurfaceVisuals = {
    'blob-surface-mesh': (ctx, getParams) => (0, units_representation_1.UnitsRepresentation)('Blob surface mesh', ctx, getParams, blob_surface_mesh_1.BlobSurfaceMeshVisual),
    'structure-blob-surface-mesh': (ctx, getParams) => (0, representation_1.ComplexRepresentation)('Structure Blob surface mesh', ctx, getParams, blob_surface_mesh_1.StructureBlobSurfaceMeshVisual),
    'blob-surface-wireframe': (ctx, getParams) => (0, units_representation_1.UnitsRepresentation)('Blob surface wireframe', ctx, getParams, blob_surface_wireframe_1.BlobSurfaceWireframeVisual),
    'structure-blob-surface-wireframe': (ctx, getParams) => (0, representation_1.ComplexRepresentation)('Structure Blob surface wireframe', ctx, getParams, blob_surface_wireframe_1.StructureBlobSurfaceWireframeVisual),
};
exports.BlobSurfaceParams = {
    ...blob_surface_mesh_1.BlobSurfaceMeshParams,
    ...blob_surface_wireframe_1.BlobSurfaceWireframeParams,
    visuals: param_definition_1.ParamDefinition.MultiSelect(['blob-surface-mesh'], param_definition_1.ParamDefinition.objectToOptions(BlobSurfaceVisuals)),
    solidInterior: param_definition_1.ParamDefinition.Boolean(true, { ...base_1.BaseGeometry.ShadingCategory, description: 'Render a solid cap where the camera near plane or a clip object cuts a closed surface' }),
};
function getBlobSurfaceParams(ctx, structure) {
    return exports.BlobSurfaceParams;
}
function BlobSurfaceRepresentation(ctx, getParams) {
    return representation_2.Representation.createMulti('Blob Surface', ctx, getParams, representation_1.StructureRepresentationStateBuilder, BlobSurfaceVisuals);
}
exports.BlobSurfaceRepresentationProvider = (0, representation_1.StructureRepresentationProvider)({
    name: 'blob-surface',
    label: 'Blob Surface',
    description: 'Displays an approximate blobby surface useful for simplified depictions.',
    factory: BlobSurfaceRepresentation,
    getParams: getBlobSurfaceParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.BlobSurfaceParams),
    defaultColorTheme: { name: 'chain-id' },
    defaultSizeTheme: { name: 'physical' },
    isApplicable: (structure) => structure.elementCount > 0
});
