"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleListUnitcell3D = exports.ParticleListWithTargets = exports.ParticlesRepresentation3D = exports.ParticleListFromTrajectory = exports.ParticleTrajectoryFromSimularium = exports.ParticleListFromMmcifAssembly = exports.ParticleListFromArtiatomiEm = exports.ParticleListFromCryoEtDataPortalNdjson = exports.ParticleListFromDynamoTbl = exports.ParticleListFromRelionStar = void 0;
const star_1 = require("../../mol-io/reader/relion/star.js");
const ndjson_1 = require("../../mol-model-formats/particles/ndjson.js");
const star_2 = require("../../mol-model-formats/particles/star.js");
const tbl_1 = require("../../mol-model-formats/particles/tbl.js");
const em_1 = require("../../mol-model-formats/particles/em.js");
const mmcif_1 = require("../../mol-model-formats/particles/mmcif.js");
const simularium_1 = require("../../mol-model-formats/particles/simularium.js");
const mol_state_1 = require("../../mol-state/index.js");
const mol_task_1 = require("../../mol-task/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const theme_1 = require("../../mol-theme/theme.js");
const objects_1 = require("../objects.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const particle_targets_1 = require("../helpers/particle-targets.js");
const object_1 = require("../../mol-state/object.js");
const unitcell_1 = require("../../mol-repr/shape/model/unitcell.js");
const cell_1 = require("../../mol-math/geometry/spacegroup/cell.js");
const ParticleListFromRelionStar = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-relion-star',
    display: { name: 'Particle List from RELION STAR', description: 'Create ParticleList from RELION STAR data.' },
    from: objects_1.PluginStateObject.Format.Cif,
    to: objects_1.PluginStateObject.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomograms: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                micrographs: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Empty selection includes all micrographs. Combined with the tomogram filter using AND.' }),
                pixelSize: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from STAR optics/particle metadata.' })),
                particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        let tomoNames = [];
        let micrographNames = [];
        try {
            tomoNames = (0, star_1.getRelionStarTomogramNames)(a.data);
            micrographNames = (0, star_1.getRelionStarMicrographNames)(a.data);
        }
        catch (_a) {
            // ignore; apply will surface parse errors
        }
        const tomoOptions = tomoNames.map(n => [n, n]);
        const micrographOptions = micrographNames.map(n => [n, n]);
        const tomoDefault = tomoNames.length > 0 ? [tomoNames[0]] : [];
        const micrographDefault = micrographNames.length > 0 ? [micrographNames[0]] : [];
        return {
            tomograms: param_definition_1.ParamDefinition.MultiSelect(tomoDefault, tomoOptions, { description: 'Empty selection includes all tomograms.' }),
            micrographs: param_definition_1.ParamDefinition.MultiSelect(micrographDefault, micrographOptions, { description: 'Empty selection includes all micrographs. Combined with the tomogram filter using AND.' }),
            pixelSize: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from STAR optics/particle metadata.' })),
            particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Create Particle List from RELION STAR', async (ctx) => {
            const relion = (0, star_1.parseRelionStar)(a.data);
            if (relion.isError)
                throw new Error(relion.message);
            const list = (0, star_2.createParticleListFromRelionStar)(relion.result, {
                tomograms: params.tomograms,
                micrographs: params.micrographs,
                pixelSize: params.pixelSize && params.pixelSize > 0 ? params.pixelSize : void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: 'RELION Particle List' });
        });
    }
});
exports.ParticleListFromRelionStar = ParticleListFromRelionStar;
const ParticleListFromDynamoTbl = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-dynamo-tbl',
    display: { name: 'Particle List from Dynamo TBL', description: 'Create ParticleList from Dynamo TBL data.' },
    from: objects_1.PluginStateObject.Format.DynamoTbl,
    to: objects_1.PluginStateObject.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomos: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                pixelSize: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from the table’s `apix` field.' })),
                particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        const ids = (0, tbl_1.getDynamoTblTomogramIds)(a.data);
        const options = ids.map(id => [String(id), String(id)]);
        const defaultValue = ids.length > 0 ? [String(ids[0])] : [];
        return {
            tomos: param_definition_1.ParamDefinition.MultiSelect(defaultValue, options, { description: 'Empty selection includes all tomograms.' }),
            pixelSize: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from the table’s `apix` field.' })),
            particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Create Particle List from Dynamo TBL', async (ctx) => {
            const list = (0, tbl_1.createParticleListFromDynamoTbl)(a.data, {
                tomos: params.tomos.map(v => Number(v)),
                pixelSize: params.pixelSize && params.pixelSize > 0 ? params.pixelSize : void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: 'Dynamo Particle List' });
        });
    }
});
exports.ParticleListFromDynamoTbl = ParticleListFromDynamoTbl;
const ParticleListFromCryoEtDataPortalNdjson = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-cryoet-data-portal-ndjson',
    display: { name: 'Particle List from CryoET NDJSON', description: 'Create ParticleList from CryoET Data Portal NDJSON data.' },
    from: objects_1.PluginStateObject.Format.CryoEtDataPortalNdjson,
    to: objects_1.PluginStateObject.Particle.List,
    params: {
        pixelSize: param_definition_1.ParamDefinition.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert pixel-space NDJSON coordinates to angstrom. Required because CryoET Data Portal NDJSON does not encode distance units.' }),
        type: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Text('')),
        particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
    }
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Create Particle List from CryoET NDJSON', async (ctx) => {
            const list = (0, ndjson_1.createParticleListFromCryoEtDataPortalNdjson)(a.data, {
                pixelSize: params.pixelSize,
                type: params.type || void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: 'CryoET NDJSON Particle List' });
        });
    }
});
exports.ParticleListFromCryoEtDataPortalNdjson = ParticleListFromCryoEtDataPortalNdjson;
const ParticleListFromArtiatomiEm = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-artiatomi-em',
    display: { name: 'Particle List from Artiatomi EM', description: 'Create ParticleList from Artiatomi EM motivelist data.' },
    from: objects_1.PluginStateObject.Format.ArtiatomiEm,
    to: objects_1.PluginStateObject.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomos: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                pixelSize: param_definition_1.ParamDefinition.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert voxel-space coordinates to angstrom. Required because Artiatomi EM files do not encode distance units.' }),
                particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        const ids = (0, em_1.getArtiatomiMotivelistTomogramIds)(a.data);
        const options = ids.map(id => [String(id), String(id)]);
        const defaultValue = ids.length > 0 ? [String(ids[0])] : [];
        return {
            tomos: param_definition_1.ParamDefinition.MultiSelect(defaultValue, options, { description: 'Empty selection includes all tomograms.' }),
            pixelSize: param_definition_1.ParamDefinition.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert voxel-space coordinates to angstrom. Required because Artiatomi EM files do not encode distance units.' }),
            particleRadius: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Create Particle List from Artiatomi EM', async () => {
            const list = (0, em_1.createParticleListFromArtiatomiEm)(a.data, {
                tomos: params.tomos.map(v => Number(v)),
                pixelSize: params.pixelSize,
                label: a.label,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: 'Artiatomi EM Particle List' });
        });
    }
});
exports.ParticleListFromArtiatomiEm = ParticleListFromArtiatomiEm;
const ParticleListFromMmcifAssembly = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-mmcif-assembly',
    display: { name: 'Particle List from mmCIF Assembly', description: 'Create ParticleList from a mmCIF (CellPack/PetWorld) assembly.' },
    from: objects_1.PluginStateObject.Format.Cif,
    to: objects_1.PluginStateObject.Particle.List,
    params: a => {
        const variant = param_definition_1.ParamDefinition.Select('auto', [
            ['auto', 'Auto'],
            ['cellpack', 'CellPack'],
            ['standard', 'Standard'],
            ['petworld', 'PetWorld'],
        ], { description: 'mmCIF variant used to interpret entity names/compartments. Auto detects from the file header and categories.' });
        const label = param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Text(''));
        const resolveTargets = param_definition_1.ParamDefinition.Boolean(true, { description: 'Build the per-target reference structures from the same mmCIF data and instance them at each particle.' });
        if (!a) {
            return {
                assemblyId: param_definition_1.ParamDefinition.Text('', { description: 'Assembly identifier from _pdbx_struct_assembly.id.' }),
                asymIds: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Empty selection includes all chains for the assembly.' }),
                variant,
                label,
                resolveTargets,
            };
        }
        let assemblyIds = [];
        try {
            assemblyIds = (0, mmcif_1.getAssemblyIdsFromMmcif)(a.data);
        }
        catch (_a) {
            // ignore; apply will surface parse errors
        }
        const assemblyOptions = assemblyIds.map(id => [id, id]);
        const defaultAssemblyId = assemblyIds.length > 0 ? assemblyIds[0] : '';
        let asymIds = [];
        try {
            asymIds = defaultAssemblyId ? (0, mmcif_1.getAsymIdsFromMmcif)(a.data, defaultAssemblyId) : [];
        }
        catch (_b) {
            // ignore; apply will surface parse errors
        }
        const asymOptions = asymIds.map(id => [id, id]);
        return {
            assemblyId: param_definition_1.ParamDefinition.Select(defaultAssemblyId, assemblyOptions, { description: 'Assembly identifier from _pdbx_struct_assembly.id.' }),
            asymIds: param_definition_1.ParamDefinition.MultiSelect([], asymOptions, { description: 'Empty selection includes all chains for the assembly.' }),
            variant,
            label,
            resolveTargets,
        };
    }
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Create Particle List from mmCIF Assembly', async (ctx) => {
            // Params default to the first assembly ID only when interactively edited; fall back
            // here too so auto-loading a file (which calls parse() with no params) still works.
            const assemblyId = params.assemblyId || (0, mmcif_1.getAssemblyIdsFromMmcif)(a.data)[0];
            if (!assemblyId) {
                throw new Error('mmCIF file contains no _pdbx_struct_assembly_gen assemblies; cannot create a particle list.');
            }
            const list = await (0, mmcif_1.createParticleListFromMmcifAssembly)(ctx, a.data, {
                assemblyId,
                asymIds: params.asymIds.length > 0 ? params.asymIds : void 0,
                variant: params.variant,
                label: params.label || a.label,
                resolveTargets: params.resolveTargets,
            });
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: 'mmCIF Particle List' });
        });
    }
});
exports.ParticleListFromMmcifAssembly = ParticleListFromMmcifAssembly;
const ParticleTrajectoryFromSimularium = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-trajectory-from-simularium',
    display: { name: 'Particle Trajectory from Simularium', description: 'Create a ParticleTrajectory wrapping all frames of a Simularium file.' },
    from: objects_1.PluginStateObject.Format.Simularium,
    to: objects_1.PluginStateObject.Particle.Trajectory,
    params: a => {
        if (!a) {
            return {
                types: param_definition_1.ParamDefinition.MultiSelect([], [], { description: 'Agent types to include. Empty selection includes all types.' }),
                scale: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Spatial scale to angstrom. Leave 0 to auto-detect from the file spatial units.' }),
                loadGeometries: param_definition_1.ParamDefinition.Boolean(true, { description: 'Load the PDB structures and OBJ meshes referenced by the agent types and instance them at each particle of the matching type.' }),
            };
        }
        const typeOptions = (0, simularium_1.getSimulariumAgentTypeNames)(a.data).map(t => [String(t.id), t.name]);
        return {
            types: param_definition_1.ParamDefinition.MultiSelect([], typeOptions, { description: 'Agent types to include. Empty selection includes all types.' }),
            scale: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 0.001 }, { description: 'Spatial scale to angstrom. Leave 0 to auto-detect from the file spatial units.' }),
            loadGeometries: param_definition_1.ParamDefinition.Boolean(true, { description: 'Load the PDB structures and OBJ meshes referenced by the agent types and instance them at each particle of the matching type.' }),
        };
    }
})({
    apply({ a, params, cache }, plugin) {
        return mol_task_1.Task.create('Particle Trajectory from Simularium', async (ctx) => {
            const assets = [];
            cache.assets = assets;
            const traj = await (0, simularium_1.createSimulariumParticleTrajectory)(a.data, {
                scale: params.scale && params.scale > 0 ? params.scale : void 0,
                typeFilter: params.types.length > 0 ? params.types.map(v => Number(v)) : void 0,
                resolveGeometry: params.loadGeometries ? (0, particle_targets_1.createSimulariumGeometryResolver)(plugin, ctx, assets) : void 0,
            });
            const frameCount = (0, simularium_1.getSimulariumFrameCount)(a.data);
            return new objects_1.PluginStateObject.Particle.Trajectory(traj, { label: a.label, description: `${frameCount} frame${frameCount !== 1 ? 's' : ''}` });
        });
    },
    dispose({ cache }) {
        var _a;
        for (const asset of (_a = cache === null || cache === void 0 ? void 0 : cache.assets) !== null && _a !== void 0 ? _a : [])
            asset.dispose();
    }
});
exports.ParticleTrajectoryFromSimularium = ParticleTrajectoryFromSimularium;
const plus1 = (v) => v + 1, minus1 = (v) => v - 1;
const ParticleListFromTrajectory = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-from-trajectory',
    display: { name: 'Particle List from Trajectory', description: 'Extract a single frame from a ParticleTrajectory.' },
    from: objects_1.PluginStateObject.Particle.Trajectory,
    to: objects_1.PluginStateObject.Particle.List,
    params: a => {
        if (!a) {
            return { frameIndex: param_definition_1.ParamDefinition.Numeric(0, {}, { description: 'Zero-based index of the frame', immediateUpdate: true }) };
        }
        return { frameIndex: param_definition_1.ParamDefinition.Converted(plus1, minus1, param_definition_1.ParamDefinition.Numeric(1, { min: 1, max: a.data.frameCount, step: 1 }, { description: 'Frame Index', immediateUpdate: true })) };
    }
})({
    isApplicable: a => a.data.frameCount > 0,
    apply({ a, params }) {
        return mol_task_1.Task.create('Particle List from Trajectory', async (ctx) => {
            const idx = Math.max(0, Math.min(params.frameIndex, a.data.frameCount - 1));
            const list = await mol_task_1.Task.resolveInContext(a.data.getFrameAtIndex(idx), ctx);
            return new objects_1.PluginStateObject.Particle.List(list, { label: list.label || 'Particles', description: `Frame ${params.frameIndex + 1} of ${a.data.frameCount}` });
        });
    }
});
exports.ParticleListFromTrajectory = ParticleListFromTrajectory;
const ParticlesRepresentation3D = objects_1.PluginStateTransform.BuiltIn({
    name: 'particles-representation-3d',
    display: '3D Representation',
    from: objects_1.PluginStateObject.Particle.List,
    to: objects_1.PluginStateObject.Particle.Representation3D,
    params: (a, ctx) => {
        const { registry, themes: themeCtx } = ctx.representation.particles;
        const type = registry.get(registry.default.name);
        if (!a) {
            const colorThemeInfo = {
                help: (value) => {
                    const { name, params } = value;
                    const p = themeCtx.colorThemeRegistry.get(name);
                    const ct = p.factory({}, params);
                    return { description: ct.description, legend: ct.legend };
                }
            };
            return {
                type: param_definition_1.ParamDefinition.Mapped(registry.default.name, registry.types, name => param_definition_1.ParamDefinition.Group(registry.get(name).getParams(themeCtx, undefined))),
                colorTheme: param_definition_1.ParamDefinition.Mapped(type.defaultColorTheme.name, themeCtx.colorThemeRegistry.types, name => param_definition_1.ParamDefinition.Group(themeCtx.colorThemeRegistry.get(name).getParams({})), colorThemeInfo),
                sizeTheme: param_definition_1.ParamDefinition.Mapped(type.defaultSizeTheme.name, themeCtx.sizeThemeRegistry.types, name => param_definition_1.ParamDefinition.Group(themeCtx.sizeThemeRegistry.get(name).getParams({})))
            };
        }
        const dataCtx = { particles: a.data };
        const colorThemeInfo = {
            help: (value) => {
                const { name, params } = value;
                const p = themeCtx.colorThemeRegistry.get(name);
                const ct = p.factory(dataCtx, params);
                return { description: ct.description, legend: ct.legend };
            }
        };
        return ({
            type: param_definition_1.ParamDefinition.Mapped(registry.default.name, registry.getApplicableTypes(a.data), name => param_definition_1.ParamDefinition.Group(registry.get(name).getParams(themeCtx, a.data))),
            colorTheme: param_definition_1.ParamDefinition.Mapped(type.defaultColorTheme.name, themeCtx.colorThemeRegistry.getApplicableTypes(dataCtx), name => param_definition_1.ParamDefinition.Group(themeCtx.colorThemeRegistry.get(name).getParams(dataCtx)), colorThemeInfo),
            sizeTheme: param_definition_1.ParamDefinition.Mapped(type.defaultSizeTheme.name, themeCtx.sizeThemeRegistry.getApplicableTypes(dataCtx), name => param_definition_1.ParamDefinition.Group(themeCtx.sizeThemeRegistry.get(name).getParams(dataCtx)))
        });
    }
})({
    canAutoUpdate({ oldParams, newParams }) {
        return oldParams.type.name === newParams.type.name;
    },
    apply({ a, params }, plugin) {
        return mol_task_1.Task.create('Particles Representation', async (ctx) => {
            var _a;
            const themes = plugin.representation.particles.themes;
            const provider = plugin.representation.particles.registry.get(params.type.name);
            const repr = provider.factory({ webgl: (_a = plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.webgl, ...themes }, provider.getParams);
            repr.setTheme(theme_1.Theme.create(themes, { particles: a.data }, params));
            const props = params.type.params || {};
            await repr.createOrUpdate(props, a.data).runInContext(ctx);
            return new objects_1.PluginStateObject.Particle.Representation3D({ repr, sourceData: a.data }, { label: provider.label });
        });
    },
    update({ a, b, oldParams, newParams }, plugin) {
        return mol_task_1.Task.create('Particles Representation', async (ctx) => {
            var _a;
            if (newParams.type.name !== oldParams.type.name)
                return mol_state_1.StateTransformer.UpdateResult.Recreate;
            const provider = plugin.representation.particles.registry.get(newParams.type.name);
            if ((_a = provider.mustRecreate) === null || _a === void 0 ? void 0 : _a.call(provider, oldParams.type.params, newParams.type.params))
                return mol_state_1.StateTransformer.UpdateResult.Recreate;
            const themes = plugin.representation.particles.themes;
            b.data.repr.setTheme(theme_1.Theme.create(themes, { particles: a.data }, newParams));
            const props = { ...b.data.repr.props, ...newParams.type.params };
            await b.data.repr.createOrUpdate(props, a.data).runInContext(ctx);
            b.data.sourceData = a.data;
            return mol_state_1.StateTransformer.UpdateResult.Updated;
        });
    }
});
exports.ParticlesRepresentation3D = ParticlesRepresentation3D;
function ParticleListWithTargetsParams(a, plugin) {
    const targetIds = a ? Array.from(a.data.targetInfo.keys()).sort((x, y) => x - y) : [];
    const targetIdDescription = targetIds.length > 0
        ? `Target ID in the particle list this object maps to. Available IDs: ${targetIds.slice(0, 32).join(', ')}${targetIds.length > 32 ? ', …' : ''}.`
        : 'Target ID in the particle list this object maps to (matches ParticleList.targets).';
    const formatOptions = (0, particle_targets_1.particleTargetFormatOptions)(plugin);
    return {
        files: param_definition_1.ParamDefinition.FileList({
            accept: (0, particle_targets_1.particleTargetFileExtensions)(plugin),
            multiple: true,
            description: 'Reference objects matched to particle targets by exact filename (without extension) and entity name.',
        }),
        targets: param_definition_1.ParamDefinition.ObjectList({
            targetId: param_definition_1.ParamDefinition.Numeric(0, { min: 0, step: 1 }, { description: targetIdDescription }),
            source: param_definition_1.ParamDefinition.MappedStatic('file', {
                file: param_definition_1.ParamDefinition.Group({
                    file: param_definition_1.ParamDefinition.File({ accept: (0, particle_targets_1.particleTargetFileExtensions)(plugin) }),
                    format: param_definition_1.ParamDefinition.Select('auto', formatOptions),
                }, { isFlat: true }),
                url: param_definition_1.ParamDefinition.Group({
                    url: param_definition_1.ParamDefinition.Url('', { label: 'URL' }),
                    format: param_definition_1.ParamDefinition.Select('auto', formatOptions),
                    isBinary: param_definition_1.ParamDefinition.Optional(param_definition_1.ParamDefinition.Boolean(false, { description: 'Leave unset to derive from the file extension.' })),
                }, { isFlat: true }),
            }, { options: [['file', 'File'], ['url', 'URL']] }),
        }, e => `Target ${e.targetId}`, {
            description: 'Reference objects instanced at each particle, mapped per particle target ID.',
        }),
        includeParent: param_definition_1.ParamDefinition.Boolean(true, { description: 'Keep the reference objects the particle list already provides (e.g. built by its format).' }),
    };
}
const ParticleListWithTargets = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-with-targets',
    display: { name: 'Particle List with Targets', description: 'Attach reference structures, shapes, or volumes that are instanced at each particle of the matching target ID.' },
    isDecorator: true,
    from: objects_1.PluginStateObject.Particle.List,
    to: objects_1.PluginStateObject.Particle.List,
    params: ParticleListWithTargetsParams,
})({
    apply({ a, params, cache }, plugin) {
        return mol_task_1.Task.create('Particle List with Targets', async (ctx) => {
            var _a;
            const transformCache = cache;
            const sources = [];
            const explicitTargetIds = new Set();
            for (const { targetId, source } of params.targets) {
                explicitTargetIds.add(targetId);
                if (source.name === 'url') {
                    sources.push({ targetId, source: { kind: 'url', url: source.params.url, format: source.params.format, isBinary: source.params.isBinary } });
                }
                else if (source.params.file) {
                    sources.push({ targetId, source: { kind: 'file', file: source.params.file, format: source.params.format } });
                }
            }
            const targetMapping = new Map();
            if (params.includeParent && a.data.targetMapping) {
                for (const [targetId, target] of a.data.targetMapping)
                    targetMapping.set(targetId, target);
            }
            const assets = [];
            transformCache.assets = assets;
            const fileMatches = (0, particle_targets_1.matchParticleTargetFiles)(a.data, (_a = params.files) !== null && _a !== void 0 ? _a : [], explicitTargetIds);
            for (const warning of fileMatches.warnings)
                plugin.log.warn(warning);
            for (const { file, targetIds } of fileMatches.matches) {
                try {
                    const target = await (0, particle_targets_1.loadParticleTarget)(plugin, ctx, { kind: 'file', file }, assets);
                    for (const targetId of targetIds)
                        targetMapping.set(targetId, target);
                }
                catch (e) {
                    console.error(e);
                    plugin.log.warn(`Could not load particle target file '${file.name}'.`);
                }
            }
            for (const { targetId, target } of await (0, particle_targets_1.loadParticleTargets)(plugin, ctx, sources, assets)) {
                targetMapping.set(targetId, target);
            }
            transformCache.sourceTargetMapping = a.data.targetMapping;
            transformCache.sourceEntityInfo = a.data.entityInfo;
            return new objects_1.PluginStateObject.Particle.List(particle_list_1.Particle.withTargets(a.data, targetMapping), { label: a.label, description: a.description });
        });
    },
    update({ a, b, oldParams, newParams, cache }, plugin) {
        const transformCache = cache;
        if (!param_definition_1.ParamDefinition.areEqual(ParticleListWithTargetsParams(a, plugin), oldParams, newParams)
            || a.data.targetMapping !== transformCache.sourceTargetMapping
            || a.data.entityInfo !== transformCache.sourceEntityInfo
            || !b.data.targetMapping) {
            return mol_state_1.StateTransformer.UpdateResult.Recreate;
        }
        b.data = particle_list_1.Particle.withTargets(a.data, b.data.targetMapping);
        b.label = a.label;
        b.description = a.description;
        return mol_state_1.StateTransformer.UpdateResult.Updated;
    },
    dispose({ cache }) {
        var _a;
        for (const asset of (_a = cache.assets) !== null && _a !== void 0 ? _a : [])
            asset.dispose();
    },
});
exports.ParticleListWithTargets = ParticleListWithTargets;
const ParticleListUnitcell3D = objects_1.PluginStateTransform.BuiltIn({
    name: 'particle-list-unitcell-3d',
    display: 'Particle List Unit Cell',
    from: objects_1.PluginStateObject.Particle.List,
    to: objects_1.PluginStateObject.Shape.Representation3D,
    params: () => ({
        ...unitcell_1.UnitcellParams,
    })
})({
    isApplicable: a => !!a.data.cell,
    canAutoUpdate({ oldParams, newParams }) {
        return true;
    },
    apply({ a, params }, plugin) {
        return mol_task_1.Task.create('Particle List Unit Cell', async (ctx) => {
            var _a;
            const { cell } = a.data;
            if (!cell)
                return object_1.StateObject.Null;
            const center = particle_list_1.Particle.getBoundary(a.data).sphere.center;
            const data = (0, unitcell_1.getUnitcellDataFromSymmetry)(cell, center, params);
            const repr = (0, unitcell_1.UnitcellRepresentation)({ webgl: (_a = plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.webgl, ...plugin.representation.structure.themes }, () => unitcell_1.UnitcellParams);
            await repr.createOrUpdate(params, data).runInContext(ctx);
            return new objects_1.PluginStateObject.Shape.Representation3D({ repr, sourceData: data }, { label: 'Unit Cell', description: cell_1.Cell.getLabel(cell) });
        });
    },
    update({ a, b, newParams }) {
        return mol_task_1.Task.create('Particle List Unit Cell', async (ctx) => {
            const { cell } = a.data;
            if (!cell)
                return mol_state_1.StateTransformer.UpdateResult.Null;
            const props = { ...b.data.repr.props, ...newParams };
            const center = particle_list_1.Particle.getBoundary(a.data).sphere.center;
            const data = (0, unitcell_1.getUnitcellDataFromSymmetry)(cell, center, props);
            await b.data.repr.createOrUpdate(props, data).runInContext(ctx);
            b.data.sourceData = data;
            b.description = cell_1.Cell.getLabel(cell);
            return mol_state_1.StateTransformer.UpdateResult.Updated;
        });
    }
});
exports.ParticleListUnitcell3D = ParticleListUnitcell3D;
