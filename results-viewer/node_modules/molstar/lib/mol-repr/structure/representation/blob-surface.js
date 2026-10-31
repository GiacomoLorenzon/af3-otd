/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
import { BlobSurfaceMeshParams, BlobSurfaceMeshVisual, StructureBlobSurfaceMeshVisual } from '../visual/blob-surface-mesh.js';
import { BlobSurfaceWireframeParams, BlobSurfaceWireframeVisual, StructureBlobSurfaceWireframeVisual } from '../visual/blob-surface-wireframe.js';
import { UnitsRepresentation } from '../units-representation.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { ComplexRepresentation, StructureRepresentationProvider, StructureRepresentationStateBuilder } from '../representation.js';
import { Representation } from '../../../mol-repr/representation.js';
import { BaseGeometry } from '../../../mol-geo/geometry/base.js';
const BlobSurfaceVisuals = {
    'blob-surface-mesh': (ctx, getParams) => UnitsRepresentation('Blob surface mesh', ctx, getParams, BlobSurfaceMeshVisual),
    'structure-blob-surface-mesh': (ctx, getParams) => ComplexRepresentation('Structure Blob surface mesh', ctx, getParams, StructureBlobSurfaceMeshVisual),
    'blob-surface-wireframe': (ctx, getParams) => UnitsRepresentation('Blob surface wireframe', ctx, getParams, BlobSurfaceWireframeVisual),
    'structure-blob-surface-wireframe': (ctx, getParams) => ComplexRepresentation('Structure Blob surface wireframe', ctx, getParams, StructureBlobSurfaceWireframeVisual),
};
export const BlobSurfaceParams = {
    ...BlobSurfaceMeshParams,
    ...BlobSurfaceWireframeParams,
    visuals: PD.MultiSelect(['blob-surface-mesh'], PD.objectToOptions(BlobSurfaceVisuals)),
    solidInterior: PD.Boolean(true, { ...BaseGeometry.ShadingCategory, description: 'Render a solid cap where the camera near plane or a clip object cuts a closed surface' }),
};
export function getBlobSurfaceParams(ctx, structure) {
    return BlobSurfaceParams;
}
export function BlobSurfaceRepresentation(ctx, getParams) {
    return Representation.createMulti('Blob Surface', ctx, getParams, StructureRepresentationStateBuilder, BlobSurfaceVisuals);
}
export const BlobSurfaceRepresentationProvider = StructureRepresentationProvider({
    name: 'blob-surface',
    label: 'Blob Surface',
    description: 'Displays an approximate blobby surface useful for simplified depictions.',
    factory: BlobSurfaceRepresentation,
    getParams: getBlobSurfaceParams,
    defaultValues: PD.getDefaultValues(BlobSurfaceParams),
    defaultColorTheme: { name: 'chain-id' },
    defaultSizeTheme: { name: 'physical' },
    isApplicable: (structure) => structure.elementCount > 0
});
