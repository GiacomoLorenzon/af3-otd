/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { PluginContext } from '../../mol-plugin/context.js';
import { StateObjectRef } from '../../mol-state/index.js';
import { PluginStateObject } from '../objects.js';
import { MmcifVariant } from '../../mol-model-formats/particles/mmcif.js';
export declare const ParticlesFormatCategory = "Particles";
interface ParticleFormatData {
    format: StateObjectRef;
    list: StateObjectRef<PluginStateObject.Particle.List>;
}
declare function simpleVisuals(plugin: PluginContext, data: ParticleFormatData): Promise<void>;
export declare const RelionStarParticlesProvider: {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomogram?: string;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Cif, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String | PluginStateObject.Data.Binary, PluginStateObject.Format.Cif, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Cif, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomograms: string[];
            micrographs: string[];
            pixelSize: number | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
};
export declare const DynamoTblParticlesProvider: {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomo?: number;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.DynamoTbl, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String, PluginStateObject.Format.DynamoTbl, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.DynamoTbl, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomos: string[];
            pixelSize: number | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
};
export declare const CryoEtDataPortalNdjsonParticlesProvider: {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        type?: string;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.CryoEtDataPortalNdjson, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String, PluginStateObject.Format.CryoEtDataPortalNdjson, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.CryoEtDataPortalNdjson, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            pixelSize: number;
            type: string | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
};
export declare const ArtiatomiEmParticlesProvider: {
    label: string;
    description: string;
    category: string;
    binaryExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomo?: number;
        pixelSize?: number;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.ArtiatomiEm, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.Binary, PluginStateObject.Format.ArtiatomiEm, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.ArtiatomiEm, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomos: string[];
            pixelSize: number;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
};
export declare const MmcifParticlesProvider: {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    binaryExtensions: string[];
    /**
     * Higher than the default (0) mmCIF/CifCore trajectory providers so that CellPack/PetWorld
     * assemblies are recognized ahead of them during auto-detection, regardless of registration order.
     */
    priority: number;
    isApplicable: (info: import("../../mol-util/file-info.js").FileNameInfo, data: Uint8Array<ArrayBufferLike> | import("../../mol-io/common/string-like.js").StringLike) => boolean;
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        assemblyId?: string;
        asymIds?: string[];
        variant?: MmcifVariant;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Cif, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String | PluginStateObject.Data.Binary, PluginStateObject.Format.Cif, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Cif, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            assemblyId: string;
            asymIds: string[];
            variant: MmcifVariant;
            label: string | undefined;
            resolveTargets: boolean;
        }>>>;
    }>;
    visuals: (plugin: PluginContext, data: ParticleFormatData) => Promise<void>;
};
export declare const SimulariumParticlesProvider: {
    label: string;
    description: string;
    category: string;
    binaryExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        frameIndex?: number;
        loadGeometries?: boolean;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Simularium, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.Binary, PluginStateObject.Format.Simularium, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        trajectory: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.Trajectory, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Simularium, PluginStateObject.Particle.Trajectory, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            types: string[];
            scale: number;
            loadGeometries: boolean;
        }>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Particle.Trajectory, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            frameIndex: number;
        }>>>;
    }>;
    visuals: (plugin: PluginContext, data: ParticleFormatData) => Promise<void>;
};
export declare const BuiltInParticlesFormats: readonly [readonly ["relion_star_particles", {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomogram?: string;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Cif, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String | PluginStateObject.Data.Binary, PluginStateObject.Format.Cif, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Cif, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomograms: string[];
            micrographs: string[];
            pixelSize: number | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
}], readonly ["dynamo_tbl_particles", {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomo?: number;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.DynamoTbl, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String, PluginStateObject.Format.DynamoTbl, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.DynamoTbl, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomos: string[];
            pixelSize: number | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
}], readonly ["cryoet_ndjson_particles", {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        type?: string;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.CryoEtDataPortalNdjson, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String, PluginStateObject.Format.CryoEtDataPortalNdjson, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.CryoEtDataPortalNdjson, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            pixelSize: number;
            type: string | undefined;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
}], readonly ["artiatomi_em_particles", {
    label: string;
    description: string;
    category: string;
    binaryExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        tomo?: number;
        pixelSize?: number;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.ArtiatomiEm, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.Binary, PluginStateObject.Format.ArtiatomiEm, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.ArtiatomiEm, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            tomos: string[];
            pixelSize: number;
            particleRadius: number;
        }>>>;
    }>;
    visuals: typeof simpleVisuals;
}], readonly ["mmcif_particles", {
    label: string;
    description: string;
    category: string;
    stringExtensions: string[];
    binaryExtensions: string[];
    /**
     * Higher than the default (0) mmCIF/CifCore trajectory providers so that CellPack/PetWorld
     * assemblies are recognized ahead of them during auto-detection, regardless of registration order.
     */
    priority: number;
    isApplicable: (info: import("../../mol-util/file-info.js").FileNameInfo, data: Uint8Array<ArrayBufferLike> | import("../../mol-io/common/string-like.js").StringLike) => boolean;
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        assemblyId?: string;
        asymIds?: string[];
        variant?: MmcifVariant;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Cif, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.String | PluginStateObject.Data.Binary, PluginStateObject.Format.Cif, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Cif, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            assemblyId: string;
            asymIds: string[];
            variant: MmcifVariant;
            label: string | undefined;
            resolveTargets: boolean;
        }>>>;
    }>;
    visuals: (plugin: PluginContext, data: ParticleFormatData) => Promise<void>;
}], readonly ["simularium_particles", {
    label: string;
    description: string;
    category: string;
    binaryExtensions: string[];
    parse: (plugin: PluginContext, data: StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>, params?: {
        label?: string;
        frameIndex?: number;
        loadGeometries?: boolean;
    }) => Promise<{
        format: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Format.Simularium, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Data.Binary, PluginStateObject.Format.Simularium, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{}>>>;
        trajectory: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.Trajectory, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Format.Simularium, PluginStateObject.Particle.Trajectory, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            types: string[];
            scale: number;
            loadGeometries: boolean;
        }>>>;
        list: import("../../mol-state/index.js").StateObjectSelector<PluginStateObject.Particle.List, import("../../mol-state/index.js").StateTransformer<PluginStateObject.Particle.Trajectory, PluginStateObject.Particle.List, import("../../mol-util/param-definition.js").ParamDefinition.Normalize<{
            frameIndex: number;
        }>>>;
    }>;
    visuals: (plugin: PluginContext, data: ParticleFormatData) => Promise<void>;
}]];
export type BuiltInParticlesFormat = (typeof BuiltInParticlesFormats)[number][0];
export {};
