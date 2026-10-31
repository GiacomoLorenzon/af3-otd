/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { Lines } from '../../../mol-geo/geometry/lines/lines.js';
import { computeMarchingCubesLines } from '../../../mol-geo/util/marching-cubes/algorithm.js';
import { UnitsLinesParams, UnitsLinesVisual } from '../units-visual.js';
import { ComplexLinesParams, ComplexLinesVisual } from '../complex-visual.js';
import { ElementIterator, getElementLoci, eachElement, getSerialElementLoci, eachSerialElement } from './util/element.js';
import { BlobDensityParams, computeUnitBlobSurface, computeStructureBlobSurface, shouldUpdateBlobGeometry } from './util/blob-surface.js';
import { Sphere3D } from '../../../mol-math/geometry.js';
const SharedParams = {
    ...BlobDensityParams,
    sizeFactor: PD.Numeric(3, { min: 0, max: 10, step: 0.1 }),
};
export const BlobSurfaceWireframeParams = {
    ...UnitsLinesParams,
    ...SharedParams,
};
export const StructureBlobSurfaceWireframeParams = {
    ...ComplexLinesParams,
    ...SharedParams,
};
//
async function createBlobSurfaceWireframe(ctx, unit, structure, theme, props, lines) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await computeUnitBlobSurface(structure, unit, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const wireframe = await computeMarchingCubesLines({ isoLevel, scalarField: field, idField }, lines).runAsChild(ctx.runtime);
    Lines.transform(wireframe, transform);
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = Sphere3D.expand(Sphere3D(), unit.boundary.sphere, maxRadius + extraRadius);
    wireframe.setBoundingSphere(sphere);
    return wireframe;
}
export function BlobSurfaceWireframeVisual(materialId) {
    return UnitsLinesVisual({
        defaultProps: PD.getDefaultValues(BlobSurfaceWireframeParams),
        createGeometry: createBlobSurfaceWireframe,
        createLocationIterator: ElementIterator.fromGroup,
        getLoci: getElementLoci,
        eachLocation: eachElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = shouldUpdateBlobGeometry(newProps, currentProps);
        }
    }, materialId);
}
//
async function createStructureBlobSurfaceWireframe(ctx, structure, theme, props, lines) {
    const { smoothness, radiusOffset } = props;
    const { transform, field, idField, radiusFactor, maxRadius } = await computeStructureBlobSurface(structure, theme.size, props).runInContext(ctx.runtime);
    const isoLevel = Math.exp(-smoothness) / radiusFactor;
    const wireframe = await computeMarchingCubesLines({ isoLevel, scalarField: field, idField }, lines).runAsChild(ctx.runtime);
    Lines.transform(wireframe, transform);
    const extraRadius = radiusOffset * (1 + Math.exp(-smoothness));
    const sphere = Sphere3D.expand(Sphere3D(), structure.boundary.sphere, maxRadius + extraRadius);
    wireframe.setBoundingSphere(sphere);
    return wireframe;
}
export function StructureBlobSurfaceWireframeVisual(materialId) {
    return ComplexLinesVisual({
        defaultProps: PD.getDefaultValues(StructureBlobSurfaceWireframeParams),
        createGeometry: createStructureBlobSurfaceWireframe,
        createLocationIterator: ElementIterator.fromStructure,
        getLoci: getSerialElementLoci,
        eachLocation: eachSerialElement,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = shouldUpdateBlobGeometry(newProps, currentProps);
        }
    }, materialId);
}
