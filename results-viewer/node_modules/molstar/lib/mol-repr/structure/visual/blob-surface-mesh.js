/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { UnitsMeshParams, UnitsMeshVisual } from '../units-visual.js';
import { ComplexMeshParams, ComplexMeshVisual } from '../complex-visual.js';
import { Mesh } from '../../../mol-geo/geometry/mesh/mesh.js';
import { computeMarchingCubesMesh } from '../../../mol-geo/util/marching-cubes/algorithm.js';
import { ElementIterator, getElementLoci, eachElement, getSerialElementLoci, eachSerialElement } from './util/element.js';
import { BlobDensityParams, computeUnitBlobSurface, computeStructureBlobSurface, shouldUpdateBlobGeometry } from './util/blob-surface.js';
import { Sphere3D } from '../../../mol-math/geometry.js';
import { ValueCell } from '../../../mol-util/value-cell.js';
export const BlobSurfaceMeshParams = {
    ...UnitsMeshParams,
    ...BlobDensityParams,
};
export const StructureBlobSurfaceMeshParams = {
    ...ComplexMeshParams,
    ...BlobDensityParams,
};
//
async function createBlobSurfaceMesh(ctx, unit, structure, theme, props, mesh) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await computeUnitBlobSurface(structure, unit, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const surface = await computeMarchingCubesMesh({ isoLevel, scalarField: field, idField }, mesh).runAsChild(ctx.runtime);
    Mesh.transform(surface, transform);
    if (ctx.webgl && !ctx.webgl.isWebGL2) {
        Mesh.uniformTriangleGroup(surface);
        ValueCell.updateIfChanged(surface.varyingGroup, false);
    }
    else {
        ValueCell.updateIfChanged(surface.varyingGroup, true);
    }
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = Sphere3D.expand(Sphere3D(), unit.boundary.sphere, maxRadius + extraRadius);
    surface.setBoundingSphere(sphere);
    return surface;
}
export function BlobSurfaceMeshVisual(materialId) {
    return UnitsMeshVisual({
        defaultProps: PD.getDefaultValues(BlobSurfaceMeshParams),
        createGeometry: createBlobSurfaceMesh,
        createLocationIterator: ElementIterator.fromGroup,
        getLoci: getElementLoci,
        eachLocation: eachElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = shouldUpdateBlobGeometry(newProps, currentProps);
        }
    }, materialId);
}
//
async function createStructureBlobSurfaceMesh(ctx, structure, theme, props, mesh) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await computeStructureBlobSurface(structure, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const surface = await computeMarchingCubesMesh({ isoLevel, scalarField: field, idField }, mesh).runAsChild(ctx.runtime);
    Mesh.transform(surface, transform);
    if (ctx.webgl && !ctx.webgl.isWebGL2) {
        Mesh.uniformTriangleGroup(surface);
        ValueCell.updateIfChanged(surface.varyingGroup, false);
    }
    else {
        ValueCell.updateIfChanged(surface.varyingGroup, true);
    }
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = Sphere3D.expand(Sphere3D(), structure.boundary.sphere, maxRadius + extraRadius);
    surface.setBoundingSphere(sphere);
    return surface;
}
export function StructureBlobSurfaceMeshVisual(materialId) {
    return ComplexMeshVisual({
        defaultProps: PD.getDefaultValues(StructureBlobSurfaceMeshParams),
        createGeometry: createStructureBlobSurfaceMesh,
        createLocationIterator: ElementIterator.fromStructure,
        getLoci: getSerialElementLoci,
        eachLocation: eachSerialElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = shouldUpdateBlobGeometry(newProps, currentProps);
        }
    }, materialId);
}
