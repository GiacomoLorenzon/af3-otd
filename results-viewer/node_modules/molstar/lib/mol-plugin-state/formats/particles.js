/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { StateTransforms } from '../transforms.js';
import { DataFormatProvider } from './provider.js';
import { StateObjectRef } from '../../mol-state/index.js';
import { looksLikeMmcifParticles } from '../../mol-model-formats/particles/mmcif.js';
import { getParticleTargetGroups } from '../../mol-model/particles/particle-list.js';
export const ParticlesFormatCategory = 'Particles';
/** Whether the particle list has target objects and whether some particles are without one. */
function getParticleTargetCoverage(particles) {
    const mapping = particles === null || particles === void 0 ? void 0 : particles.targetMapping;
    if (!particles || !mapping || mapping.size === 0) {
        return { hasTargets: false, hasUntargeted: !!particles && particles.count > 0 };
    }
    const { targetIds } = getParticleTargetGroups(particles);
    let hasTargets = false;
    let hasUntargeted = false;
    for (let i = 0; i < targetIds.length; ++i) {
        if (mapping.has(targetIds[i]))
            hasTargets = true;
        else
            hasUntargeted = true;
    }
    return { hasTargets, hasUntargeted };
}
function complexVisuals(plugin, data, targetProps) {
    var _a, _b, _c, _d, _e, _f;
    const builder = plugin.state.data.build();
    const particleList = (_b = (_a = StateObjectRef.resolveAndCheck(plugin.state.data, data.list)) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data;
    const { hasTargets, hasUntargeted } = getParticleTargetCoverage(particleList);
    const hasEntities = !!(particleList === null || particleList === void 0 ? void 0 : particleList.entityInfo);
    const hasCompartments = !!(particleList === null || particleList === void 0 ? void 0 : particleList.compartmentInfo);
    const colorTheme = (hasEntities && hasCompartments) ? 'particle-hierarchy'
        : hasEntities ? 'particle-entity'
            : hasCompartments ? 'particle-compartment'
                : 'particle-index';
    if (hasTargets) {
        builder.to(data.list)
            .apply(StateTransforms.Particles.ParticlesRepresentation3D, {
            type: { name: 'target', params: (_c = targetProps === null || targetProps === void 0 ? void 0 : targetProps.params) !== null && _c !== void 0 ? _c : {} },
            colorTheme: (_d = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _d !== void 0 ? _d : { name: colorTheme, params: {} },
        });
    }
    if (hasUntargeted) {
        builder.to(data.list)
            .apply(StateTransforms.Particles.ParticlesRepresentation3D, {
            type: { name: 'spacefill', params: { excludeTargets: hasTargets } },
            colorTheme: (_e = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _e !== void 0 ? _e : { name: colorTheme, params: {} },
            ...((targetProps === null || targetProps === void 0 ? void 0 : targetProps.sizeTheme) && { sizeTheme: targetProps.sizeTheme }),
        });
        if ((particleList === null || particleList === void 0 ? void 0 : particleList.fibers) && particleList.fibers.count > 0) {
            builder.to(data.list)
                .apply(StateTransforms.Particles.ParticlesRepresentation3D, {
                type: { name: 'fibers', params: {} },
                colorTheme: (_f = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _f !== void 0 ? _f : { name: colorTheme, params: {} },
                ...((targetProps === null || targetProps === void 0 ? void 0 : targetProps.sizeTheme) && { sizeTheme: targetProps.sizeTheme }),
            });
        }
    }
    builder.to(data.list)
        .apply(StateTransforms.Particles.ParticleListUnitcell3D, { attachment: 'center' });
    return builder.commit();
}
function simpleVisuals(plugin, data) {
    const builder = plugin.state.data.build();
    builder.to(data.list)
        .apply(StateTransforms.Particles.ParticlesRepresentation3D, { type: { name: 'spacefill', params: {} } });
    builder.to(data.list)
        .apply(StateTransforms.Particles.ParticleListUnitcell3D, { attachment: 'center' });
    return builder.commit();
}
//
export const RelionStarParticlesProvider = DataFormatProvider({
    label: 'RELION STAR Particles',
    description: 'RELION STAR Particles',
    category: ParticlesFormatCategory,
    stringExtensions: ['star'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const list = format.apply(StateTransforms.Particles.ParticleListFromRelionStar, {
            tomograms: (params === null || params === void 0 ? void 0 : params.tomogram) ? [params.tomogram] : [],
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
export const DynamoTblParticlesProvider = DataFormatProvider({
    label: 'Dynamo TBL Particles',
    description: 'Dynamo TBL Particles',
    category: ParticlesFormatCategory,
    stringExtensions: ['tbl'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseDynamoTbl, void 0, { state: { isGhost: true } });
        const list = format.apply(StateTransforms.Particles.ParticleListFromDynamoTbl, {
            tomos: (params === null || params === void 0 ? void 0 : params.tomo) !== void 0 ? [String(params.tomo)] : [],
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
export const CryoEtDataPortalNdjsonParticlesProvider = DataFormatProvider({
    label: 'CryoET NDJSON Particles',
    description: 'CryoET NDJSON Particles',
    category: ParticlesFormatCategory,
    stringExtensions: ['ndjson'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseCryoEtDataPortalNdjson, void 0, { state: { isGhost: true } });
        const list = format.apply(StateTransforms.Particles.ParticleListFromCryoEtDataPortalNdjson, {
            type: params === null || params === void 0 ? void 0 : params.type,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
export const ArtiatomiEmParticlesProvider = DataFormatProvider({
    label: 'Artiatomi EM Particles',
    description: 'Artiatomi EM Particles',
    category: ParticlesFormatCategory,
    binaryExtensions: ['em'],
    parse: async (plugin, data, params) => {
        var _a;
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseArtiatomiEm, void 0, { state: { isGhost: true } });
        const list = format.apply(StateTransforms.Particles.ParticleListFromArtiatomiEm, {
            tomos: (params === null || params === void 0 ? void 0 : params.tomo) !== void 0 ? [String(params.tomo)] : [],
            pixelSize: (_a = params === null || params === void 0 ? void 0 : params.pixelSize) !== null && _a !== void 0 ? _a : 1,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
export const MmcifParticlesProvider = DataFormatProvider({
    label: 'mmCIF Particles',
    description: 'mmCIF Particles (CellPack / PetWorld assemblies)',
    category: ParticlesFormatCategory,
    stringExtensions: ['cif'],
    binaryExtensions: ['bcif'],
    /**
     * Higher than the default (0) mmCIF/CifCore trajectory providers so that CellPack/PetWorld
     * assemblies are recognized ahead of them during auto-detection, regardless of registration order.
     */
    priority: 10,
    isApplicable: (info, data) => looksLikeMmcifParticles(info, data),
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const list = format.apply(StateTransforms.Particles.ParticleListFromMmcifAssembly, {
            assemblyId: params === null || params === void 0 ? void 0 : params.assemblyId,
            asymIds: params === null || params === void 0 ? void 0 : params.asymIds,
            variant: params === null || params === void 0 ? void 0 : params.variant,
            label: params === null || params === void 0 ? void 0 : params.label,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: (plugin, data) => complexVisuals(plugin, data),
});
export const SimulariumParticlesProvider = DataFormatProvider({
    label: 'Simularium Particles',
    description: 'Simularium Particles',
    category: ParticlesFormatCategory,
    binaryExtensions: ['simularium'],
    parse: async (plugin, data, params) => {
        var _a, _b;
        const format = plugin.state.data.build()
            .to(data)
            .apply(StateTransforms.Data.ParseSimularium, void 0, { state: { isGhost: false } });
        const trajectory = format.apply(StateTransforms.Particles.ParticleTrajectoryFromSimularium, {
            loadGeometries: (_a = params === null || params === void 0 ? void 0 : params.loadGeometries) !== null && _a !== void 0 ? _a : true,
        });
        const list = trajectory.apply(StateTransforms.Particles.ParticleListFromTrajectory, {
            frameIndex: (_b = params === null || params === void 0 ? void 0 : params.frameIndex) !== null && _b !== void 0 ? _b : 0,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, trajectory: trajectory.selector, list: list.selector };
    },
    visuals: (plugin, data) => complexVisuals(plugin, data),
});
export const BuiltInParticlesFormats = [
    ['relion_star_particles', RelionStarParticlesProvider],
    ['dynamo_tbl_particles', DynamoTblParticlesProvider],
    ['cryoet_ndjson_particles', CryoEtDataPortalNdjsonParticlesProvider],
    ['artiatomi_em_particles', ArtiatomiEmParticlesProvider],
    ['mmcif_particles', MmcifParticlesProvider],
    ['simularium_particles', SimulariumParticlesProvider],
];
