"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BuiltInParticlesFormats = exports.SimulariumParticlesProvider = exports.MmcifParticlesProvider = exports.ArtiatomiEmParticlesProvider = exports.CryoEtDataPortalNdjsonParticlesProvider = exports.DynamoTblParticlesProvider = exports.RelionStarParticlesProvider = exports.ParticlesFormatCategory = void 0;
const transforms_1 = require("../transforms.js");
const provider_1 = require("./provider.js");
const mol_state_1 = require("../../mol-state/index.js");
const mmcif_1 = require("../../mol-model-formats/particles/mmcif.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
exports.ParticlesFormatCategory = 'Particles';
/** Whether the particle list has target objects and whether some particles are without one. */
function getParticleTargetCoverage(particles) {
    const mapping = particles === null || particles === void 0 ? void 0 : particles.targetMapping;
    if (!particles || !mapping || mapping.size === 0) {
        return { hasTargets: false, hasUntargeted: !!particles && particles.count > 0 };
    }
    const { targetIds } = (0, particle_list_1.getParticleTargetGroups)(particles);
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
    const particleList = (_b = (_a = mol_state_1.StateObjectRef.resolveAndCheck(plugin.state.data, data.list)) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data;
    const { hasTargets, hasUntargeted } = getParticleTargetCoverage(particleList);
    const hasEntities = !!(particleList === null || particleList === void 0 ? void 0 : particleList.entityInfo);
    const hasCompartments = !!(particleList === null || particleList === void 0 ? void 0 : particleList.compartmentInfo);
    const colorTheme = (hasEntities && hasCompartments) ? 'particle-hierarchy'
        : hasEntities ? 'particle-entity'
            : hasCompartments ? 'particle-compartment'
                : 'particle-index';
    if (hasTargets) {
        builder.to(data.list)
            .apply(transforms_1.StateTransforms.Particles.ParticlesRepresentation3D, {
            type: { name: 'target', params: (_c = targetProps === null || targetProps === void 0 ? void 0 : targetProps.params) !== null && _c !== void 0 ? _c : {} },
            colorTheme: (_d = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _d !== void 0 ? _d : { name: colorTheme, params: {} },
        });
    }
    if (hasUntargeted) {
        builder.to(data.list)
            .apply(transforms_1.StateTransforms.Particles.ParticlesRepresentation3D, {
            type: { name: 'spacefill', params: { excludeTargets: hasTargets } },
            colorTheme: (_e = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _e !== void 0 ? _e : { name: colorTheme, params: {} },
            ...((targetProps === null || targetProps === void 0 ? void 0 : targetProps.sizeTheme) && { sizeTheme: targetProps.sizeTheme }),
        });
        if ((particleList === null || particleList === void 0 ? void 0 : particleList.fibers) && particleList.fibers.count > 0) {
            builder.to(data.list)
                .apply(transforms_1.StateTransforms.Particles.ParticlesRepresentation3D, {
                type: { name: 'fibers', params: {} },
                colorTheme: (_f = targetProps === null || targetProps === void 0 ? void 0 : targetProps.colorTheme) !== null && _f !== void 0 ? _f : { name: colorTheme, params: {} },
                ...((targetProps === null || targetProps === void 0 ? void 0 : targetProps.sizeTheme) && { sizeTheme: targetProps.sizeTheme }),
            });
        }
    }
    builder.to(data.list)
        .apply(transforms_1.StateTransforms.Particles.ParticleListUnitcell3D, { attachment: 'center' });
    return builder.commit();
}
function simpleVisuals(plugin, data) {
    const builder = plugin.state.data.build();
    builder.to(data.list)
        .apply(transforms_1.StateTransforms.Particles.ParticlesRepresentation3D, { type: { name: 'spacefill', params: {} } });
    builder.to(data.list)
        .apply(transforms_1.StateTransforms.Particles.ParticleListUnitcell3D, { attachment: 'center' });
    return builder.commit();
}
//
exports.RelionStarParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'RELION STAR Particles',
    description: 'RELION STAR Particles',
    category: exports.ParticlesFormatCategory,
    stringExtensions: ['star'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const list = format.apply(transforms_1.StateTransforms.Particles.ParticleListFromRelionStar, {
            tomograms: (params === null || params === void 0 ? void 0 : params.tomogram) ? [params.tomogram] : [],
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
exports.DynamoTblParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'Dynamo TBL Particles',
    description: 'Dynamo TBL Particles',
    category: exports.ParticlesFormatCategory,
    stringExtensions: ['tbl'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseDynamoTbl, void 0, { state: { isGhost: true } });
        const list = format.apply(transforms_1.StateTransforms.Particles.ParticleListFromDynamoTbl, {
            tomos: (params === null || params === void 0 ? void 0 : params.tomo) !== void 0 ? [String(params.tomo)] : [],
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
exports.CryoEtDataPortalNdjsonParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'CryoET NDJSON Particles',
    description: 'CryoET NDJSON Particles',
    category: exports.ParticlesFormatCategory,
    stringExtensions: ['ndjson'],
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseCryoEtDataPortalNdjson, void 0, { state: { isGhost: true } });
        const list = format.apply(transforms_1.StateTransforms.Particles.ParticleListFromCryoEtDataPortalNdjson, {
            type: params === null || params === void 0 ? void 0 : params.type,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
exports.ArtiatomiEmParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'Artiatomi EM Particles',
    description: 'Artiatomi EM Particles',
    category: exports.ParticlesFormatCategory,
    binaryExtensions: ['em'],
    parse: async (plugin, data, params) => {
        var _a;
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseArtiatomiEm, void 0, { state: { isGhost: true } });
        const list = format.apply(transforms_1.StateTransforms.Particles.ParticleListFromArtiatomiEm, {
            tomos: (params === null || params === void 0 ? void 0 : params.tomo) !== void 0 ? [String(params.tomo)] : [],
            pixelSize: (_a = params === null || params === void 0 ? void 0 : params.pixelSize) !== null && _a !== void 0 ? _a : 1,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, list: list.selector };
    },
    visuals: simpleVisuals,
});
exports.MmcifParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'mmCIF Particles',
    description: 'mmCIF Particles (CellPack / PetWorld assemblies)',
    category: exports.ParticlesFormatCategory,
    stringExtensions: ['cif'],
    binaryExtensions: ['bcif'],
    /**
     * Higher than the default (0) mmCIF/CifCore trajectory providers so that CellPack/PetWorld
     * assemblies are recognized ahead of them during auto-detection, regardless of registration order.
     */
    priority: 10,
    isApplicable: (info, data) => (0, mmcif_1.looksLikeMmcifParticles)(info, data),
    parse: async (plugin, data, params) => {
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const list = format.apply(transforms_1.StateTransforms.Particles.ParticleListFromMmcifAssembly, {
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
exports.SimulariumParticlesProvider = (0, provider_1.DataFormatProvider)({
    label: 'Simularium Particles',
    description: 'Simularium Particles',
    category: exports.ParticlesFormatCategory,
    binaryExtensions: ['simularium'],
    parse: async (plugin, data, params) => {
        var _a, _b;
        const format = plugin.state.data.build()
            .to(data)
            .apply(transforms_1.StateTransforms.Data.ParseSimularium, void 0, { state: { isGhost: false } });
        const trajectory = format.apply(transforms_1.StateTransforms.Particles.ParticleTrajectoryFromSimularium, {
            loadGeometries: (_a = params === null || params === void 0 ? void 0 : params.loadGeometries) !== null && _a !== void 0 ? _a : true,
        });
        const list = trajectory.apply(transforms_1.StateTransforms.Particles.ParticleListFromTrajectory, {
            frameIndex: (_b = params === null || params === void 0 ? void 0 : params.frameIndex) !== null && _b !== void 0 ? _b : 0,
        });
        await format.commit({ revertOnError: true });
        return { format: format.selector, trajectory: trajectory.selector, list: list.selector };
    },
    visuals: (plugin, data) => complexVisuals(plugin, data),
});
exports.BuiltInParticlesFormats = [
    ['relion_star_particles', exports.RelionStarParticlesProvider],
    ['dynamo_tbl_particles', exports.DynamoTblParticlesProvider],
    ['cryoet_ndjson_particles', exports.CryoEtDataPortalNdjsonParticlesProvider],
    ['artiatomi_em_particles', exports.ArtiatomiEmParticlesProvider],
    ['mmcif_particles', exports.MmcifParticlesProvider],
    ['simularium_particles', exports.SimulariumParticlesProvider],
];
