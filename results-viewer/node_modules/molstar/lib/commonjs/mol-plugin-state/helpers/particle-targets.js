"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.particleTargetFormatOptions = particleTargetFormatOptions;
exports.particleTargetFileExtensions = particleTargetFileExtensions;
exports.matchParticleTargetFiles = matchParticleTargetFiles;
exports.loadParticleTarget = loadParticleTarget;
exports.loadParticleTargets = loadParticleTargets;
exports.particleTargetSourceFromPdbIdOrUrl = particleTargetSourceFromPdbIdOrUrl;
exports.createSimulariumGeometryResolver = createSimulariumGeometryResolver;
const structure_1 = require("../../mol-model/structure.js");
const config_1 = require("../../mol-plugin/config.js");
const mol_task_1 = require("../../mol-task/index.js");
const assets_1 = require("../../mol-util/assets.js");
const file_info_1 = require("../../mol-util/file-info.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const provider_1 = require("../formats/provider.js");
/** The registered formats that can be loaded as a reference object for a particle target. */
function targetFormatProviders(plugin) {
    return plugin.dataFormats.list.filter(e => !!e.provider.parseRaw);
}
/** Options for a `PD.Select` of the supported target formats, including auto-detection. */
function particleTargetFormatOptions(plugin) {
    return [
        ['auto', 'Auto'],
        ...targetFormatProviders(plugin).map(e => [e.name, e.provider.label]),
    ];
}
/** Comma separated extension list for a `PD.File` accept attribute. */
function particleTargetFileExtensions(plugin) {
    var _a, _b;
    const extensions = new Set();
    for (const { provider } of targetFormatProviders(plugin)) {
        (_a = provider.stringExtensions) === null || _a === void 0 ? void 0 : _a.forEach(e => extensions.add(e));
        (_b = provider.binaryExtensions) === null || _b === void 0 ? void 0 : _b.forEach(e => extensions.add(e));
    }
    return Array.from(extensions).map(e => `.${e}`).join(',');
}
/** Match files by basename to the entity name associated with each particle target id. */
function matchParticleTargetFiles(particles, files, excludedTargetIds) {
    var _a, _b, _c;
    const warnings = [];
    const { entityInfo, targetInfo } = particles;
    if (!entityInfo) {
        if (files.length > 0)
            warnings.push('Cannot match particle target files because the particle list has no entity metadata.');
        return { matches: [], warnings };
    }
    const targetIdsByName = new Map();
    const excludedNames = new Set();
    for (const [targetId, info] of targetInfo) {
        const name = info.entity !== undefined ? (_a = entityInfo.get(info.entity)) === null || _a === void 0 ? void 0 : _a.name : undefined;
        if (name === undefined) {
            if (!(excludedTargetIds === null || excludedTargetIds === void 0 ? void 0 : excludedTargetIds.has(targetId)))
                warnings.push(`Cannot match particle target ${targetId} because it has no entity name.`);
            continue;
        }
        if (excludedTargetIds === null || excludedTargetIds === void 0 ? void 0 : excludedTargetIds.has(targetId)) {
            excludedNames.add(name);
            continue;
        }
        let targetIds = targetIdsByName.get(name);
        if (!targetIds) {
            targetIds = [];
            targetIdsByName.set(name, targetIds);
        }
        targetIds.push(targetId);
    }
    const filesByBase = new Map();
    for (const file of files) {
        const base = (0, file_info_1.getFileNameInfo)((_c = (_b = file.file) === null || _b === void 0 ? void 0 : _b.name) !== null && _c !== void 0 ? _c : file.name).base;
        let entries = filesByBase.get(base);
        if (!entries) {
            entries = [];
            filesByBase.set(base, entries);
        }
        entries.push(file);
    }
    const matches = [];
    for (const [base, entries] of filesByBase) {
        if (entries.length !== 1) {
            warnings.push(`Cannot match particle target files named '${base}' because the filename is not unique.`);
            continue;
        }
        const targetIds = targetIdsByName.get(base);
        if (!targetIds) {
            if (excludedNames.has(base))
                continue;
            warnings.push(`Could not match particle target file '${entries[0].name}' to an entity name.`);
            continue;
        }
        matches.push({ file: entries[0], targetIds });
    }
    return { matches, warnings };
}
/** Turn a parsed data object into the reference object of a particle target. */
async function particleTargetFromParsed(plugin, ctx, parsed, name) {
    var _a, _b;
    const volume = (_a = parsed.volume) !== null && _a !== void 0 ? _a : (_b = parsed.volumes) === null || _b === void 0 ? void 0 : _b[0];
    if (volume)
        return { kind: 'volume', volume };
    if (parsed.shape) {
        const provider = parsed.shape;
        const shape = await provider.getShape(ctx, provider.data, param_definition_1.ParamDefinition.getDefaultValues(provider.params));
        return { kind: 'shape', shape };
    }
    if (parsed.structure) {
        return { kind: 'structure', structure: parsed.structure };
    }
    if (parsed.trajectory) {
        const model = await mol_task_1.Task.resolveInContext(parsed.trajectory.getFrameAtIndex(0), ctx);
        return { kind: 'structure', structure: structure_1.Structure.ofModel(model) };
    }
    throw new Error(`'${name}' does not provide a structure, shape, or volume.`);
}
/**
 * Load a reference object (structure, shape, or volume) for a particle target from a URL or
 * a file using the registered data format providers. The object is meant to be attached to a
 * `ParticleList` via its `targetMapping`.
 *
 * The resolved asset is kept in the asset manager (so it is part of session snapshots) and
 * added to `assets`, whose owner must dispose the wrappers. Without `assets` it is released
 * again once parsed.
 */
async function loadParticleTarget(plugin, ctx, source, assets) {
    var _a, _b, _c;
    const asset = source.kind === 'url'
        ? assets_1.Asset.getUrlAsset(plugin.managers.asset, source.url)
        : source.file;
    const info = (0, file_info_1.getFileNameInfo)(source.kind === 'url'
        ? assets_1.Asset.getUrl(source.url)
        : (_b = (_a = source.file.file) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : source.file.name);
    const isBinary = (_c = (source.kind === 'url' ? source.isBinary : undefined)) !== null && _c !== void 0 ? _c : plugin.dataFormats.binaryExtensions.has(info.ext);
    const wrapper = await plugin.managers.asset.resolve(asset, isBinary ? 'binary' : 'string').runInContext(ctx);
    let keepAsset = false;
    try {
        const data = wrapper.data;
        const provider = !source.format || source.format === 'auto'
            ? plugin.dataFormats.auto(info, (0, provider_1.rawDataObject)(data))
            : plugin.dataFormats.get(source.format);
        if (!provider)
            throw new Error(`Could not find a data format provider for '${info.name}'.`);
        if (!provider.parseRaw)
            throw new Error(`The '${provider.label}' format cannot be used as a particle target.`);
        const target = await particleTargetFromParsed(plugin, ctx, await provider.parseRaw(plugin, ctx, data), info.name);
        if (assets) {
            assets.push(wrapper);
            keepAsset = true;
        }
        return target;
    }
    finally {
        if (!keepAsset)
            wrapper.dispose();
    }
}
/** Load the reference objects of several targets, skipping the ones that fail with a warning. */
async function loadParticleTargets(plugin, ctx, sources, assets) {
    const entries = [];
    for (const { targetId, source } of sources) {
        try {
            entries.push({ targetId, target: await loadParticleTarget(plugin, ctx, source, assets) });
        }
        catch (e) {
            console.error(e);
            plugin.log.warn(`Could not load the reference object for particle target ${targetId}.`);
        }
    }
    return entries;
}
/**
 * Resolve a value that is either a 4-character PDB id or a direct URL into a target source,
 * mirroring the `DownloadStructure` action: PDB ids are fetched from the default provider.
 */
function particleTargetSourceFromPdbIdOrUrl(plugin, idOrUrl) {
    const id = idOrUrl.trim();
    if (/^[1-9][a-z0-9]{3}$/i.test(id)) {
        const provider = plugin.config.get(config_1.PluginConfig.Download.DefaultPdbProvider) || 'pdbe';
        const url = provider === 'rcsb'
            ? `https://models.rcsb.org/${id.toUpperCase()}.bcif`
            : `https://www.ebi.ac.uk/pdbe/entry-files/download/${id.toLowerCase()}.bcif`;
        return { kind: 'url', url, format: 'mmcif', isBinary: true };
    }
    return { kind: 'url', url: id };
}
/** Resolves the geometries referenced by Simularium agent types into reference objects. */
function createSimulariumGeometryResolver(plugin, ctx, assets) {
    return async (geometry) => {
        const source = geometry.displayType === 'PDB'
            ? particleTargetSourceFromPdbIdOrUrl(plugin, geometry.url)
            : { kind: 'url', url: geometry.url };
        try {
            return await loadParticleTarget(plugin, ctx, source, assets);
        }
        catch (e) {
            console.error(e);
            plugin.log.warn(`Could not load the geometry of the Simularium agent type '${geometry.name}'.`);
            return undefined;
        }
    };
}
