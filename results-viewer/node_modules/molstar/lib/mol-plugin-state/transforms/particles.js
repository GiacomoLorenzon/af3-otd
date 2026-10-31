/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { parseRelionStar, getRelionStarTomogramNames, getRelionStarMicrographNames } from '../../mol-io/reader/relion/star.js';
import { createParticleListFromCryoEtDataPortalNdjson } from '../../mol-model-formats/particles/ndjson.js';
import { createParticleListFromRelionStar } from '../../mol-model-formats/particles/star.js';
import { createParticleListFromDynamoTbl, getDynamoTblTomogramIds } from '../../mol-model-formats/particles/tbl.js';
import { createParticleListFromArtiatomiEm, getArtiatomiMotivelistTomogramIds } from '../../mol-model-formats/particles/em.js';
import { createParticleListFromMmcifAssembly, getAssemblyIdsFromMmcif, getAsymIdsFromMmcif } from '../../mol-model-formats/particles/mmcif.js';
import { createSimulariumParticleTrajectory, getSimulariumAgentTypeNames, getSimulariumFrameCount } from '../../mol-model-formats/particles/simularium.js';
import { StateTransformer } from '../../mol-state/index.js';
import { Task } from '../../mol-task/index.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { Theme } from '../../mol-theme/theme.js';
import { PluginStateObject as SO, PluginStateTransform } from '../objects.js';
import { Particle } from '../../mol-model/particles/particle-list.js';
import { createSimulariumGeometryResolver, loadParticleTarget, loadParticleTargets, matchParticleTargetFiles, particleTargetFileExtensions, particleTargetFormatOptions } from '../helpers/particle-targets.js';
import { StateObject } from '../../mol-state/object.js';
import { getUnitcellDataFromSymmetry, UnitcellParams, UnitcellRepresentation } from '../../mol-repr/shape/model/unitcell.js';
import { Cell } from '../../mol-math/geometry/spacegroup/cell.js';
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
const ParticleListFromRelionStar = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-relion-star',
    display: { name: 'Particle List from RELION STAR', description: 'Create ParticleList from RELION STAR data.' },
    from: SO.Format.Cif,
    to: SO.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomograms: PD.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                micrographs: PD.MultiSelect([], [], { description: 'Empty selection includes all micrographs. Combined with the tomogram filter using AND.' }),
                pixelSize: PD.Optional(PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from STAR optics/particle metadata.' })),
                particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        let tomoNames = [];
        let micrographNames = [];
        try {
            tomoNames = getRelionStarTomogramNames(a.data);
            micrographNames = getRelionStarMicrographNames(a.data);
        }
        catch (_a) {
            // ignore; apply will surface parse errors
        }
        const tomoOptions = tomoNames.map(n => [n, n]);
        const micrographOptions = micrographNames.map(n => [n, n]);
        const tomoDefault = tomoNames.length > 0 ? [tomoNames[0]] : [];
        const micrographDefault = micrographNames.length > 0 ? [micrographNames[0]] : [];
        return {
            tomograms: PD.MultiSelect(tomoDefault, tomoOptions, { description: 'Empty selection includes all tomograms.' }),
            micrographs: PD.MultiSelect(micrographDefault, micrographOptions, { description: 'Empty selection includes all micrographs. Combined with the tomogram filter using AND.' }),
            pixelSize: PD.Optional(PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from STAR optics/particle metadata.' })),
            particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return Task.create('Create Particle List from RELION STAR', async (ctx) => {
            const relion = parseRelionStar(a.data);
            if (relion.isError)
                throw new Error(relion.message);
            const list = createParticleListFromRelionStar(relion.result, {
                tomograms: params.tomograms,
                micrographs: params.micrographs,
                pixelSize: params.pixelSize && params.pixelSize > 0 ? params.pixelSize : void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: 'RELION Particle List' });
        });
    }
});
const ParticleListFromDynamoTbl = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-dynamo-tbl',
    display: { name: 'Particle List from Dynamo TBL', description: 'Create ParticleList from Dynamo TBL data.' },
    from: SO.Format.DynamoTbl,
    to: SO.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomos: PD.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                pixelSize: PD.Optional(PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from the table’s `apix` field.' })),
                particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        const ids = getDynamoTblTomogramIds(a.data);
        const options = ids.map(id => [String(id), String(id)]);
        const defaultValue = ids.length > 0 ? [String(ids[0])] : [];
        return {
            tomos: PD.MultiSelect(defaultValue, options, { description: 'Empty selection includes all tomograms.' }),
            pixelSize: PD.Optional(PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Override pixel size in Å/pixel for converting pixel-space coordinates to angstrom. Leave 0 to auto-detect from the table’s `apix` field.' })),
            particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return Task.create('Create Particle List from Dynamo TBL', async (ctx) => {
            const list = createParticleListFromDynamoTbl(a.data, {
                tomos: params.tomos.map(v => Number(v)),
                pixelSize: params.pixelSize && params.pixelSize > 0 ? params.pixelSize : void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: 'Dynamo Particle List' });
        });
    }
});
const ParticleListFromCryoEtDataPortalNdjson = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-cryoet-data-portal-ndjson',
    display: { name: 'Particle List from CryoET NDJSON', description: 'Create ParticleList from CryoET Data Portal NDJSON data.' },
    from: SO.Format.CryoEtDataPortalNdjson,
    to: SO.Particle.List,
    params: {
        pixelSize: PD.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert pixel-space NDJSON coordinates to angstrom. Required because CryoET Data Portal NDJSON does not encode distance units.' }),
        type: PD.Optional(PD.Text('')),
        particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
    }
})({
    apply({ a, params }) {
        return Task.create('Create Particle List from CryoET NDJSON', async (ctx) => {
            const list = createParticleListFromCryoEtDataPortalNdjson(a.data, {
                pixelSize: params.pixelSize,
                type: params.type || void 0,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: 'CryoET NDJSON Particle List' });
        });
    }
});
const ParticleListFromArtiatomiEm = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-artiatomi-em',
    display: { name: 'Particle List from Artiatomi EM', description: 'Create ParticleList from Artiatomi EM motivelist data.' },
    from: SO.Format.ArtiatomiEm,
    to: SO.Particle.List,
    params: a => {
        if (!a) {
            return {
                tomos: PD.MultiSelect([], [], { description: 'Empty selection includes all tomograms.' }),
                pixelSize: PD.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert voxel-space coordinates to angstrom. Required because Artiatomi EM files do not encode distance units.' }),
                particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
            };
        }
        const ids = getArtiatomiMotivelistTomogramIds(a.data);
        const options = ids.map(id => [String(id), String(id)]);
        const defaultValue = ids.length > 0 ? [String(ids[0])] : [];
        return {
            tomos: PD.MultiSelect(defaultValue, options, { description: 'Empty selection includes all tomograms.' }),
            pixelSize: PD.Numeric(1, { min: 0, step: 0.001 }, { description: 'Pixel size in Å/pixel used to convert voxel-space coordinates to angstrom. Required because Artiatomi EM files do not encode distance units.' }),
            particleRadius: PD.Numeric(0, { min: 0, step: 0.1 }, { description: 'Uniform particle radius in angstrom. Leave 0 to omit.' }),
        };
    }
})({
    apply({ a, params }) {
        return Task.create('Create Particle List from Artiatomi EM', async () => {
            const list = createParticleListFromArtiatomiEm(a.data, {
                tomos: params.tomos.map(v => Number(v)),
                pixelSize: params.pixelSize,
                label: a.label,
                particleRadius: params.particleRadius > 0 ? params.particleRadius : void 0,
            });
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: 'Artiatomi EM Particle List' });
        });
    }
});
const ParticleListFromMmcifAssembly = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-mmcif-assembly',
    display: { name: 'Particle List from mmCIF Assembly', description: 'Create ParticleList from a mmCIF (CellPack/PetWorld) assembly.' },
    from: SO.Format.Cif,
    to: SO.Particle.List,
    params: a => {
        const variant = PD.Select('auto', [
            ['auto', 'Auto'],
            ['cellpack', 'CellPack'],
            ['standard', 'Standard'],
            ['petworld', 'PetWorld'],
        ], { description: 'mmCIF variant used to interpret entity names/compartments. Auto detects from the file header and categories.' });
        const label = PD.Optional(PD.Text(''));
        const resolveTargets = PD.Boolean(true, { description: 'Build the per-target reference structures from the same mmCIF data and instance them at each particle.' });
        if (!a) {
            return {
                assemblyId: PD.Text('', { description: 'Assembly identifier from _pdbx_struct_assembly.id.' }),
                asymIds: PD.MultiSelect([], [], { description: 'Empty selection includes all chains for the assembly.' }),
                variant,
                label,
                resolveTargets,
            };
        }
        let assemblyIds = [];
        try {
            assemblyIds = getAssemblyIdsFromMmcif(a.data);
        }
        catch (_a) {
            // ignore; apply will surface parse errors
        }
        const assemblyOptions = assemblyIds.map(id => [id, id]);
        const defaultAssemblyId = assemblyIds.length > 0 ? assemblyIds[0] : '';
        let asymIds = [];
        try {
            asymIds = defaultAssemblyId ? getAsymIdsFromMmcif(a.data, defaultAssemblyId) : [];
        }
        catch (_b) {
            // ignore; apply will surface parse errors
        }
        const asymOptions = asymIds.map(id => [id, id]);
        return {
            assemblyId: PD.Select(defaultAssemblyId, assemblyOptions, { description: 'Assembly identifier from _pdbx_struct_assembly.id.' }),
            asymIds: PD.MultiSelect([], asymOptions, { description: 'Empty selection includes all chains for the assembly.' }),
            variant,
            label,
            resolveTargets,
        };
    }
})({
    apply({ a, params }) {
        return Task.create('Create Particle List from mmCIF Assembly', async (ctx) => {
            // Params default to the first assembly ID only when interactively edited; fall back
            // here too so auto-loading a file (which calls parse() with no params) still works.
            const assemblyId = params.assemblyId || getAssemblyIdsFromMmcif(a.data)[0];
            if (!assemblyId) {
                throw new Error('mmCIF file contains no _pdbx_struct_assembly_gen assemblies; cannot create a particle list.');
            }
            const list = await createParticleListFromMmcifAssembly(ctx, a.data, {
                assemblyId,
                asymIds: params.asymIds.length > 0 ? params.asymIds : void 0,
                variant: params.variant,
                label: params.label || a.label,
                resolveTargets: params.resolveTargets,
            });
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: 'mmCIF Particle List' });
        });
    }
});
const ParticleTrajectoryFromSimularium = PluginStateTransform.BuiltIn({
    name: 'particle-trajectory-from-simularium',
    display: { name: 'Particle Trajectory from Simularium', description: 'Create a ParticleTrajectory wrapping all frames of a Simularium file.' },
    from: SO.Format.Simularium,
    to: SO.Particle.Trajectory,
    params: a => {
        if (!a) {
            return {
                types: PD.MultiSelect([], [], { description: 'Agent types to include. Empty selection includes all types.' }),
                scale: PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Spatial scale to angstrom. Leave 0 to auto-detect from the file spatial units.' }),
                loadGeometries: PD.Boolean(true, { description: 'Load the PDB structures and OBJ meshes referenced by the agent types and instance them at each particle of the matching type.' }),
            };
        }
        const typeOptions = getSimulariumAgentTypeNames(a.data).map(t => [String(t.id), t.name]);
        return {
            types: PD.MultiSelect([], typeOptions, { description: 'Agent types to include. Empty selection includes all types.' }),
            scale: PD.Numeric(0, { min: 0, step: 0.001 }, { description: 'Spatial scale to angstrom. Leave 0 to auto-detect from the file spatial units.' }),
            loadGeometries: PD.Boolean(true, { description: 'Load the PDB structures and OBJ meshes referenced by the agent types and instance them at each particle of the matching type.' }),
        };
    }
})({
    apply({ a, params, cache }, plugin) {
        return Task.create('Particle Trajectory from Simularium', async (ctx) => {
            const assets = [];
            cache.assets = assets;
            const traj = await createSimulariumParticleTrajectory(a.data, {
                scale: params.scale && params.scale > 0 ? params.scale : void 0,
                typeFilter: params.types.length > 0 ? params.types.map(v => Number(v)) : void 0,
                resolveGeometry: params.loadGeometries ? createSimulariumGeometryResolver(plugin, ctx, assets) : void 0,
            });
            const frameCount = getSimulariumFrameCount(a.data);
            return new SO.Particle.Trajectory(traj, { label: a.label, description: `${frameCount} frame${frameCount !== 1 ? 's' : ''}` });
        });
    },
    dispose({ cache }) {
        var _a;
        for (const asset of (_a = cache === null || cache === void 0 ? void 0 : cache.assets) !== null && _a !== void 0 ? _a : [])
            asset.dispose();
    }
});
const plus1 = (v) => v + 1, minus1 = (v) => v - 1;
const ParticleListFromTrajectory = PluginStateTransform.BuiltIn({
    name: 'particle-list-from-trajectory',
    display: { name: 'Particle List from Trajectory', description: 'Extract a single frame from a ParticleTrajectory.' },
    from: SO.Particle.Trajectory,
    to: SO.Particle.List,
    params: a => {
        if (!a) {
            return { frameIndex: PD.Numeric(0, {}, { description: 'Zero-based index of the frame', immediateUpdate: true }) };
        }
        return { frameIndex: PD.Converted(plus1, minus1, PD.Numeric(1, { min: 1, max: a.data.frameCount, step: 1 }, { description: 'Frame Index', immediateUpdate: true })) };
    }
})({
    isApplicable: a => a.data.frameCount > 0,
    apply({ a, params }) {
        return Task.create('Particle List from Trajectory', async (ctx) => {
            const idx = Math.max(0, Math.min(params.frameIndex, a.data.frameCount - 1));
            const list = await Task.resolveInContext(a.data.getFrameAtIndex(idx), ctx);
            return new SO.Particle.List(list, { label: list.label || 'Particles', description: `Frame ${params.frameIndex + 1} of ${a.data.frameCount}` });
        });
    }
});
const ParticlesRepresentation3D = PluginStateTransform.BuiltIn({
    name: 'particles-representation-3d',
    display: '3D Representation',
    from: SO.Particle.List,
    to: SO.Particle.Representation3D,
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
                type: PD.Mapped(registry.default.name, registry.types, name => PD.Group(registry.get(name).getParams(themeCtx, undefined))),
                colorTheme: PD.Mapped(type.defaultColorTheme.name, themeCtx.colorThemeRegistry.types, name => PD.Group(themeCtx.colorThemeRegistry.get(name).getParams({})), colorThemeInfo),
                sizeTheme: PD.Mapped(type.defaultSizeTheme.name, themeCtx.sizeThemeRegistry.types, name => PD.Group(themeCtx.sizeThemeRegistry.get(name).getParams({})))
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
            type: PD.Mapped(registry.default.name, registry.getApplicableTypes(a.data), name => PD.Group(registry.get(name).getParams(themeCtx, a.data))),
            colorTheme: PD.Mapped(type.defaultColorTheme.name, themeCtx.colorThemeRegistry.getApplicableTypes(dataCtx), name => PD.Group(themeCtx.colorThemeRegistry.get(name).getParams(dataCtx)), colorThemeInfo),
            sizeTheme: PD.Mapped(type.defaultSizeTheme.name, themeCtx.sizeThemeRegistry.getApplicableTypes(dataCtx), name => PD.Group(themeCtx.sizeThemeRegistry.get(name).getParams(dataCtx)))
        });
    }
})({
    canAutoUpdate({ oldParams, newParams }) {
        return oldParams.type.name === newParams.type.name;
    },
    apply({ a, params }, plugin) {
        return Task.create('Particles Representation', async (ctx) => {
            var _a;
            const themes = plugin.representation.particles.themes;
            const provider = plugin.representation.particles.registry.get(params.type.name);
            const repr = provider.factory({ webgl: (_a = plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.webgl, ...themes }, provider.getParams);
            repr.setTheme(Theme.create(themes, { particles: a.data }, params));
            const props = params.type.params || {};
            await repr.createOrUpdate(props, a.data).runInContext(ctx);
            return new SO.Particle.Representation3D({ repr, sourceData: a.data }, { label: provider.label });
        });
    },
    update({ a, b, oldParams, newParams }, plugin) {
        return Task.create('Particles Representation', async (ctx) => {
            var _a;
            if (newParams.type.name !== oldParams.type.name)
                return StateTransformer.UpdateResult.Recreate;
            const provider = plugin.representation.particles.registry.get(newParams.type.name);
            if ((_a = provider.mustRecreate) === null || _a === void 0 ? void 0 : _a.call(provider, oldParams.type.params, newParams.type.params))
                return StateTransformer.UpdateResult.Recreate;
            const themes = plugin.representation.particles.themes;
            b.data.repr.setTheme(Theme.create(themes, { particles: a.data }, newParams));
            const props = { ...b.data.repr.props, ...newParams.type.params };
            await b.data.repr.createOrUpdate(props, a.data).runInContext(ctx);
            b.data.sourceData = a.data;
            return StateTransformer.UpdateResult.Updated;
        });
    }
});
function ParticleListWithTargetsParams(a, plugin) {
    const targetIds = a ? Array.from(a.data.targetInfo.keys()).sort((x, y) => x - y) : [];
    const targetIdDescription = targetIds.length > 0
        ? `Target ID in the particle list this object maps to. Available IDs: ${targetIds.slice(0, 32).join(', ')}${targetIds.length > 32 ? ', …' : ''}.`
        : 'Target ID in the particle list this object maps to (matches ParticleList.targets).';
    const formatOptions = particleTargetFormatOptions(plugin);
    return {
        files: PD.FileList({
            accept: particleTargetFileExtensions(plugin),
            multiple: true,
            description: 'Reference objects matched to particle targets by exact filename (without extension) and entity name.',
        }),
        targets: PD.ObjectList({
            targetId: PD.Numeric(0, { min: 0, step: 1 }, { description: targetIdDescription }),
            source: PD.MappedStatic('file', {
                file: PD.Group({
                    file: PD.File({ accept: particleTargetFileExtensions(plugin) }),
                    format: PD.Select('auto', formatOptions),
                }, { isFlat: true }),
                url: PD.Group({
                    url: PD.Url('', { label: 'URL' }),
                    format: PD.Select('auto', formatOptions),
                    isBinary: PD.Optional(PD.Boolean(false, { description: 'Leave unset to derive from the file extension.' })),
                }, { isFlat: true }),
            }, { options: [['file', 'File'], ['url', 'URL']] }),
        }, e => `Target ${e.targetId}`, {
            description: 'Reference objects instanced at each particle, mapped per particle target ID.',
        }),
        includeParent: PD.Boolean(true, { description: 'Keep the reference objects the particle list already provides (e.g. built by its format).' }),
    };
}
const ParticleListWithTargets = PluginStateTransform.BuiltIn({
    name: 'particle-list-with-targets',
    display: { name: 'Particle List with Targets', description: 'Attach reference structures, shapes, or volumes that are instanced at each particle of the matching target ID.' },
    isDecorator: true,
    from: SO.Particle.List,
    to: SO.Particle.List,
    params: ParticleListWithTargetsParams,
})({
    apply({ a, params, cache }, plugin) {
        return Task.create('Particle List with Targets', async (ctx) => {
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
            const fileMatches = matchParticleTargetFiles(a.data, (_a = params.files) !== null && _a !== void 0 ? _a : [], explicitTargetIds);
            for (const warning of fileMatches.warnings)
                plugin.log.warn(warning);
            for (const { file, targetIds } of fileMatches.matches) {
                try {
                    const target = await loadParticleTarget(plugin, ctx, { kind: 'file', file }, assets);
                    for (const targetId of targetIds)
                        targetMapping.set(targetId, target);
                }
                catch (e) {
                    console.error(e);
                    plugin.log.warn(`Could not load particle target file '${file.name}'.`);
                }
            }
            for (const { targetId, target } of await loadParticleTargets(plugin, ctx, sources, assets)) {
                targetMapping.set(targetId, target);
            }
            transformCache.sourceTargetMapping = a.data.targetMapping;
            transformCache.sourceEntityInfo = a.data.entityInfo;
            return new SO.Particle.List(Particle.withTargets(a.data, targetMapping), { label: a.label, description: a.description });
        });
    },
    update({ a, b, oldParams, newParams, cache }, plugin) {
        const transformCache = cache;
        if (!PD.areEqual(ParticleListWithTargetsParams(a, plugin), oldParams, newParams)
            || a.data.targetMapping !== transformCache.sourceTargetMapping
            || a.data.entityInfo !== transformCache.sourceEntityInfo
            || !b.data.targetMapping) {
            return StateTransformer.UpdateResult.Recreate;
        }
        b.data = Particle.withTargets(a.data, b.data.targetMapping);
        b.label = a.label;
        b.description = a.description;
        return StateTransformer.UpdateResult.Updated;
    },
    dispose({ cache }) {
        var _a;
        for (const asset of (_a = cache.assets) !== null && _a !== void 0 ? _a : [])
            asset.dispose();
    },
});
const ParticleListUnitcell3D = PluginStateTransform.BuiltIn({
    name: 'particle-list-unitcell-3d',
    display: 'Particle List Unit Cell',
    from: SO.Particle.List,
    to: SO.Shape.Representation3D,
    params: () => ({
        ...UnitcellParams,
    })
})({
    isApplicable: a => !!a.data.cell,
    canAutoUpdate({ oldParams, newParams }) {
        return true;
    },
    apply({ a, params }, plugin) {
        return Task.create('Particle List Unit Cell', async (ctx) => {
            var _a;
            const { cell } = a.data;
            if (!cell)
                return StateObject.Null;
            const center = Particle.getBoundary(a.data).sphere.center;
            const data = getUnitcellDataFromSymmetry(cell, center, params);
            const repr = UnitcellRepresentation({ webgl: (_a = plugin.canvas3d) === null || _a === void 0 ? void 0 : _a.webgl, ...plugin.representation.structure.themes }, () => UnitcellParams);
            await repr.createOrUpdate(params, data).runInContext(ctx);
            return new SO.Shape.Representation3D({ repr, sourceData: data }, { label: 'Unit Cell', description: Cell.getLabel(cell) });
        });
    },
    update({ a, b, newParams }) {
        return Task.create('Particle List Unit Cell', async (ctx) => {
            const { cell } = a.data;
            if (!cell)
                return StateTransformer.UpdateResult.Null;
            const props = { ...b.data.repr.props, ...newParams };
            const center = Particle.getBoundary(a.data).sphere.center;
            const data = getUnitcellDataFromSymmetry(cell, center, props);
            await b.data.repr.createOrUpdate(props, data).runInContext(ctx);
            b.data.sourceData = data;
            b.description = Cell.getLabel(cell);
            return StateTransformer.UpdateResult.Updated;
        });
    }
});
