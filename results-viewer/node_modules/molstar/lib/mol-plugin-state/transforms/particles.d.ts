/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { MmcifVariant } from '../../mol-model-formats/particles/mmcif.js';
import { StateTransformer } from '../../mol-state/index.js';
import { Asset } from '../../mol-util/assets.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { PluginStateObject as SO } from '../objects.js';
export { ParticleListFromRelionStar };
export { ParticleListFromDynamoTbl };
export { ParticleListFromCryoEtDataPortalNdjson };
export { ParticleListFromArtiatomiEm };
export { ParticleListFromMmcifAssembly };
export { ParticleTrajectoryFromSimularium };
export { ParticleListFromTrajectory };
export { ParticlesRepresentation3D };
export { ParticleListWithTargets };
export { ParticleListUnitcell3D };
type ParticleListFromRelionStar = typeof ParticleListFromRelionStar;
declare const ParticleListFromRelionStar: StateTransformer<SO.Format.Cif, SO.Particle.List, PD.Normalize<{
    tomograms: string[];
    micrographs: string[];
    pixelSize: number | undefined;
    particleRadius: number;
}>>;
type ParticleListFromDynamoTbl = typeof ParticleListFromDynamoTbl;
declare const ParticleListFromDynamoTbl: StateTransformer<SO.Format.DynamoTbl, SO.Particle.List, PD.Normalize<{
    tomos: string[];
    pixelSize: number | undefined;
    particleRadius: number;
}>>;
type ParticleListFromCryoEtDataPortalNdjson = typeof ParticleListFromCryoEtDataPortalNdjson;
declare const ParticleListFromCryoEtDataPortalNdjson: StateTransformer<SO.Format.CryoEtDataPortalNdjson, SO.Particle.List, PD.Normalize<{
    pixelSize: number;
    type: string | undefined;
    particleRadius: number;
}>>;
type ParticleListFromArtiatomiEm = typeof ParticleListFromArtiatomiEm;
declare const ParticleListFromArtiatomiEm: StateTransformer<SO.Format.ArtiatomiEm, SO.Particle.List, PD.Normalize<{
    tomos: string[];
    pixelSize: number;
    particleRadius: number;
}>>;
type ParticleListFromMmcifAssembly = typeof ParticleListFromMmcifAssembly;
declare const ParticleListFromMmcifAssembly: StateTransformer<SO.Format.Cif, SO.Particle.List, PD.Normalize<{
    assemblyId: string;
    asymIds: string[];
    variant: MmcifVariant;
    label: string | undefined;
    resolveTargets: boolean;
}>>;
type ParticleTrajectoryFromSimularium = typeof ParticleTrajectoryFromSimularium;
declare const ParticleTrajectoryFromSimularium: StateTransformer<SO.Format.Simularium, SO.Particle.Trajectory, PD.Normalize<{
    types: string[];
    scale: number;
    loadGeometries: boolean;
}>>;
type ParticleListFromTrajectory = typeof ParticleListFromTrajectory;
declare const ParticleListFromTrajectory: StateTransformer<SO.Particle.Trajectory, SO.Particle.List, PD.Normalize<{
    frameIndex: number;
}>>;
type ParticlesRepresentation3D = typeof ParticlesRepresentation3D;
declare const ParticlesRepresentation3D: StateTransformer<SO.Particle.List, SO.Particle.Representation3D, PD.Normalize<{
    type: PD.NamedParams<any, string>;
    colorTheme: PD.NamedParams<any, string>;
    sizeTheme: PD.NamedParams<any, string>;
}>>;
type ParticleListWithTargets = typeof ParticleListWithTargets;
declare const ParticleListWithTargets: StateTransformer<SO.Particle.List, SO.Particle.List, PD.Normalize<{
    files: Asset.File[] | null;
    targets: PD.Normalize<{
        targetId: /*elided*/ any;
        source: /*elided*/ any;
    }>[];
    includeParent: boolean;
}>>;
type ParticleListUnitcell3D = typeof ParticleListUnitcell3D;
declare const ParticleListUnitcell3D: StateTransformer<SO.Particle.List, SO.Shape.Representation3D, PD.Normalize<{
    cellColor: import("../../mol-util/color/index.js").Color;
    cellScale: number;
    ref: "origin" | "model";
    attachment: "center" | "corner";
    doubleSided: boolean;
    flipSided: boolean;
    flatShaded: boolean;
    ignoreLight: boolean;
    celShaded: boolean;
    xrayShaded: boolean | "inverted";
    transparentBackfaces: "off" | "on" | "opaque";
    solidInterior: boolean;
    bumpFrequency: number;
    bumpAmplitude: number;
    interior: PD.Normalize<{
        color: /*elided*/ any;
        colorStrength: /*elided*/ any;
        substance: /*elided*/ any;
        substanceStrength: /*elided*/ any;
    }>;
    animation: PD.Normalize<{
        wiggleMode: /*elided*/ any;
        wiggleSpeed: /*elided*/ any;
        wiggleAmplitude: /*elided*/ any;
        wiggleFrequency: /*elided*/ any;
        tumbleSpeed: /*elided*/ any;
        tumbleAmplitude: /*elided*/ any;
        tumbleFrequency: /*elided*/ any;
    }>;
    alpha: number;
    quality: "auto" | "medium" | "high" | "low" | "custom" | "highest" | "higher" | "lower" | "lowest";
    material: PD.Normalize<{
        metalness: number;
        roughness: number;
        bumpiness: number;
    }>;
    clip: PD.Normalize<{
        variant: /*elided*/ any;
        objects: /*elided*/ any;
    }>;
    emissive: number;
    density: number;
    instanceGranularity: import("../../mol-geo/geometry/base.js").InstanceGranularityValue;
    renderMerged: import("../../mol-geo/geometry/base.js").RenderMergedValue;
    lod: import("../../mol-math/linear-algebra.js").Vec3;
    cellSize: number;
    batchSize: number;
}>>;
