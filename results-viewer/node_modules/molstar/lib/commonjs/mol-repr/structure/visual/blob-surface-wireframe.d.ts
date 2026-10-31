/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { UnitsVisual } from '../units-visual.js';
import { ComplexVisual } from '../complex-visual.js';
export declare const BlobSurfaceWireframeParams: {
    sizeFactor: PD.Numeric;
    ignoreHydrogens: PD.BooleanParam;
    ignoreHydrogensVariant: PD.Select<"all" | "non-polar">;
    traceOnly: PD.BooleanParam;
    includeParent: PD.BooleanParam;
    blobSize: PD.Numeric;
    blobMethod: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "grid"> | PD.NamedParams<PD.Normalize<{
        iterations: number;
    }>, "clustering">>;
    resolution: PD.Numeric;
    adjustResolution: PD.BooleanParam;
    blobShape: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "ellipsoid"> | PD.NamedParams<PD.Normalize<{
        degree: number;
        regularization: number;
    }>, "sphericalHarmonics">>;
    radiusOffset: PD.Numeric;
    smoothness: PD.Numeric;
    unitKinds: PD.MultiSelect<"spheres" | "gaussians" | "atomic">;
    lineSizeAttenuation: PD.BooleanParam;
    animation: PD.Group<PD.Normalize<{
        wiggleMode: "position" | "group";
        wiggleSpeed: number;
        wiggleAmplitude: number;
        wiggleFrequency: number;
        tumbleSpeed: number;
        tumbleAmplitude: number;
        tumbleFrequency: number;
    }>>;
    alpha: PD.Numeric;
    quality: PD.Select<"auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest">;
    material: PD.Group<PD.Normalize<{
        metalness: number;
        roughness: number;
        bumpiness: number;
    }>>;
    clip: PD.Group<PD.Normalize<{
        variant: import("../../../mol-util/clip.js").Clip.Variant;
        objects: PD.Normalize<{
            type: /*elided*/ any;
            invert: /*elided*/ any;
            position: /*elided*/ any;
            rotation: /*elided*/ any;
            scale: /*elided*/ any;
            transform: /*elided*/ any;
        }>[];
    }>>;
    emissive: PD.Numeric;
    density: PD.Numeric;
    instanceGranularity: PD.Select<import("../../../mol-geo/geometry/base.js").InstanceGranularityValue>;
    renderMerged: PD.Select<import("../../../mol-geo/geometry/base.js").RenderMergedValue>;
    lod: PD.Vec3;
    cellSize: PD.Numeric;
    batchSize: PD.Numeric;
};
export type BlobSurfaceWireframeParams = typeof BlobSurfaceWireframeParams;
export declare const StructureBlobSurfaceWireframeParams: {
    sizeFactor: PD.Numeric;
    ignoreHydrogens: PD.BooleanParam;
    ignoreHydrogensVariant: PD.Select<"all" | "non-polar">;
    traceOnly: PD.BooleanParam;
    includeParent: PD.BooleanParam;
    blobSize: PD.Numeric;
    blobMethod: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "grid"> | PD.NamedParams<PD.Normalize<{
        iterations: number;
    }>, "clustering">>;
    resolution: PD.Numeric;
    adjustResolution: PD.BooleanParam;
    blobShape: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "ellipsoid"> | PD.NamedParams<PD.Normalize<{
        degree: number;
        regularization: number;
    }>, "sphericalHarmonics">>;
    radiusOffset: PD.Numeric;
    smoothness: PD.Numeric;
    unitKinds: PD.MultiSelect<"spheres" | "gaussians" | "atomic">;
    lineSizeAttenuation: PD.BooleanParam;
    animation: PD.Group<PD.Normalize<{
        wiggleMode: "position" | "group";
        wiggleSpeed: number;
        wiggleAmplitude: number;
        wiggleFrequency: number;
        tumbleSpeed: number;
        tumbleAmplitude: number;
        tumbleFrequency: number;
    }>>;
    alpha: PD.Numeric;
    quality: PD.Select<"auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest">;
    material: PD.Group<PD.Normalize<{
        metalness: number;
        roughness: number;
        bumpiness: number;
    }>>;
    clip: PD.Group<PD.Normalize<{
        variant: import("../../../mol-util/clip.js").Clip.Variant;
        objects: PD.Normalize<{
            type: /*elided*/ any;
            invert: /*elided*/ any;
            position: /*elided*/ any;
            rotation: /*elided*/ any;
            scale: /*elided*/ any;
            transform: /*elided*/ any;
        }>[];
    }>>;
    emissive: PD.Numeric;
    density: PD.Numeric;
    instanceGranularity: PD.Select<import("../../../mol-geo/geometry/base.js").InstanceGranularityValue>;
    renderMerged: PD.Select<import("../../../mol-geo/geometry/base.js").RenderMergedValue>;
    lod: PD.Vec3;
    cellSize: PD.Numeric;
    batchSize: PD.Numeric;
};
export type StructureBlobSurfaceWireframeParams = typeof StructureBlobSurfaceWireframeParams;
export declare function BlobSurfaceWireframeVisual(materialId: number): UnitsVisual<BlobSurfaceWireframeParams>;
export declare function StructureBlobSurfaceWireframeVisual(materialId: number): ComplexVisual<StructureBlobSurfaceWireframeParams>;
