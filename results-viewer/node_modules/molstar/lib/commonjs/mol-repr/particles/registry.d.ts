/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { ParticleList } from '../../mol-model/particles/particle-list.js';
import { Representation, RepresentationProvider, RepresentationRegistry } from '../representation.js';
import { ParticleTargetRepresentationProvider } from './representation/target/representation.js';
export declare class ParticleRepresentationRegistry extends RepresentationRegistry<ParticleList, Representation.State> {
    constructor();
}
export declare namespace ParticleRepresentationRegistry {
    export const BuiltIn: {
        spacefill: import("./representation.js").ParticleRepresentationProvider<{
            solidInterior: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            tryUseImpostor: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            detail: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            excludeFibers: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            excludeTargets: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            doubleSided: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            flipSided: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            flatShaded: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            ignoreLight: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            celShaded: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            xrayShaded: import("../../mol-util/param-definition.js").ParamDefinition.Select<boolean | "inverted">;
            transparentBackfaces: import("../../mol-util/param-definition.js").ParamDefinition.Select<"off" | "on" | "opaque">;
            bumpFrequency: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            bumpAmplitude: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            interior: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                color: import("../../mol-util/color/index.js").Color;
                colorStrength: number;
                substance: import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                    metalness: number;
                    roughness: number;
                    bumpiness: number;
                }>;
                substanceStrength: number;
            }>>;
            animation: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                wiggleMode: "position" | "group";
                wiggleSpeed: number;
                wiggleAmplitude: number;
                wiggleFrequency: number;
                tumbleSpeed: number;
                tumbleAmplitude: number;
                tumbleFrequency: number;
            }>>;
            alpha: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            quality: import("../../mol-util/param-definition.js").ParamDefinition.Select<"auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest">;
            material: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                metalness: number;
                roughness: number;
                bumpiness: number;
            }>>;
            clip: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                variant: import("../../mol-util/clip.js").Clip.Variant;
                objects: import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                    type: /*elided*/ any;
                    invert: /*elided*/ any;
                    position: /*elided*/ any;
                    rotation: /*elided*/ any;
                    scale: /*elided*/ any;
                    transform: /*elided*/ any;
                }>[];
            }>>;
            emissive: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            density: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            instanceGranularity: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").InstanceGranularityValue>;
            renderMerged: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").RenderMergedValue>;
            lod: import("../../mol-util/param-definition.js").ParamDefinition.Vec3;
            cellSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            batchSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            sizeFactor: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            clipPrimitive: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            approximate: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            alphaThickness: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            lodLevels: import("../../mol-util/param-definition.js").ParamDefinition.ObjectList<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                minDistance: number;
                maxDistance: number;
                overlap: number;
                stride: number;
                scaleBias: number;
            }>>;
        }, "spacefill">;
        orientation: import("./representation.js").ParticleRepresentationProvider<{
            visuals: import("../../mol-util/param-definition.js").ParamDefinition.MultiSelect<"axes">;
            axisLength: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            xColor: import("../../mol-util/param-definition.js").ParamDefinition.Color;
            yColor: import("../../mol-util/param-definition.js").ParamDefinition.Color;
            zColor: import("../../mol-util/param-definition.js").ParamDefinition.Color;
            sizeFactor: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            lineSizeAttenuation: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            animation: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                wiggleMode: "position" | "group";
                wiggleSpeed: number;
                wiggleAmplitude: number;
                wiggleFrequency: number;
                tumbleSpeed: number;
                tumbleAmplitude: number;
                tumbleFrequency: number;
            }>>;
            alpha: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            quality: import("../../mol-util/param-definition.js").ParamDefinition.Select<"auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest">;
            material: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                metalness: number;
                roughness: number;
                bumpiness: number;
            }>>;
            clip: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                variant: import("../../mol-util/clip.js").Clip.Variant;
                objects: import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                    type: /*elided*/ any;
                    invert: /*elided*/ any;
                    position: /*elided*/ any;
                    rotation: /*elided*/ any;
                    scale: /*elided*/ any;
                    transform: /*elided*/ any;
                }>[];
            }>>;
            emissive: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            density: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            instanceGranularity: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").InstanceGranularityValue>;
            renderMerged: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").RenderMergedValue>;
            lod: import("../../mol-util/param-definition.js").ParamDefinition.Vec3;
            cellSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            batchSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
        }, "orientation">;
        fibers: import("./representation.js").ParticleRepresentationProvider<{
            visuals: import("../../mol-util/param-definition.js").ParamDefinition.MultiSelect<"lines" | "tube-mesh">;
            tubeSizeFactor: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            linearSegments: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            radialSegments: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            doubleSided: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            flipSided: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            flatShaded: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            ignoreLight: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            celShaded: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            xrayShaded: import("../../mol-util/param-definition.js").ParamDefinition.Select<boolean | "inverted">;
            transparentBackfaces: import("../../mol-util/param-definition.js").ParamDefinition.Select<"off" | "on" | "opaque">;
            solidInterior: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            bumpFrequency: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            bumpAmplitude: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            interior: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                color: import("../../mol-util/color/index.js").Color;
                colorStrength: number;
                substance: import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                    metalness: number;
                    roughness: number;
                    bumpiness: number;
                }>;
                substanceStrength: number;
            }>>;
            animation: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                wiggleMode: "position" | "group";
                wiggleSpeed: number;
                wiggleAmplitude: number;
                wiggleFrequency: number;
                tumbleSpeed: number;
                tumbleAmplitude: number;
                tumbleFrequency: number;
            }>>;
            alpha: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            quality: import("../../mol-util/param-definition.js").ParamDefinition.Select<"auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest">;
            material: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                metalness: number;
                roughness: number;
                bumpiness: number;
            }>>;
            clip: import("../../mol-util/param-definition.js").ParamDefinition.Group<import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                variant: import("../../mol-util/clip.js").Clip.Variant;
                objects: import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
                    type: /*elided*/ any;
                    invert: /*elided*/ any;
                    position: /*elided*/ any;
                    rotation: /*elided*/ any;
                    scale: /*elided*/ any;
                    transform: /*elided*/ any;
                }>[];
            }>>;
            emissive: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            density: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            instanceGranularity: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").InstanceGranularityValue>;
            renderMerged: import("../../mol-util/param-definition.js").ParamDefinition.Select<import("../../mol-geo/geometry/base.js").RenderMergedValue>;
            lod: import("../../mol-util/param-definition.js").ParamDefinition.Vec3;
            cellSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            batchSize: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            useLineStrips: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
            sizeFactor: import("../../mol-util/param-definition.js").ParamDefinition.Numeric;
            lineSizeAttenuation: import("../../mol-util/param-definition.js").ParamDefinition.BooleanParam;
        }, "fibers">;
        target: ParticleTargetRepresentationProvider<string>;
    };
    type _BuiltIn = typeof BuiltIn;
    export type BuiltIn = keyof _BuiltIn;
    export type BuiltInParams<T extends BuiltIn> = Partial<RepresentationProvider.ParamValues<_BuiltIn[T]>>;
    export {};
}
