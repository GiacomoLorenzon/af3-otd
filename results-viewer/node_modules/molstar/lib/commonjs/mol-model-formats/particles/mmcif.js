"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MmcifParticleFormat = void 0;
exports.looksLikeMmcifParticles = looksLikeMmcifParticles;
exports.getAssemblyIdsFromMmcif = getAssemblyIdsFromMmcif;
exports.getAsymIdsFromMmcif = getAsymIdsFromMmcif;
exports.createParticleListFromMmcifAssembly = createParticleListFromMmcifAssembly;
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const custom_property_1 = require("../../mol-model/custom-property.js");
const structure_1 = require("../../mol-model/structure.js");
const schema_1 = require("../../mol-io/reader/cif/schema.js");
const mmcif_1 = require("../../mol-io/reader/cif/schema/mmcif.js");
const assembly_1 = require("../structure/property/assembly.js");
const mmcif_2 = require("../structure/mmcif.js");
const operators_1 = require("./operators.js");
const binary_cif_1 = require("../../mol-io/common/binary-cif.js");
const mol_task_1 = require("../../mol-task/index.js");
const PETWORLD_CATEGORY = '_pdbx_struct_assembly_gen';
const PETWORLD_COLUMN = 'PDB_model_num';
const PETWORLD_FIELD = `${PETWORLD_CATEGORY}.${PETWORLD_COLUMN}`;
/**
 * Content-sniff a `.cif`/`.bcif` file (before full parsing) to detect whether it looks like
 * a CellPack or PetWorld mmCIF particle assembly, for use as a `DataFormatProvider.isApplicable`.
 * Returns `false` for ordinary/standard mmCIF structure files so those keep loading as
 * regular trajectories by default.
 */
function looksLikeMmcifParticles(info, data) {
    var _a;
    if (info.ext === 'bcif') {
        try {
            const bcifHeader = (0, binary_cif_1.getBinaryCifHeader)(data);
            const header = (_a = bcifHeader.dataBlocks[0]) === null || _a === void 0 ? void 0 : _a.header;
            if (header && header.toLowerCase().includes('cellpack'))
                return true;
            if ((0, binary_cif_1.binaryCifHasColumn)(bcifHeader, PETWORLD_CATEGORY, PETWORLD_COLUMN))
                return true;
        }
        catch (e) {
            console.error(e);
        }
        return false;
    }
    else if (info.ext === 'cif') {
        const str = data;
        const header = str.substring(0, 400);
        if (header.toLowerCase().includes('cellpack'))
            return true;
        if (str.includes(PETWORLD_FIELD))
            return true;
    }
    return false;
}
/**
 * Return all unique assembly IDs found in `_pdbx_struct_assembly_gen` of the first CIF block.
 * Results are sorted lexicographically.
 */
function getAssemblyIdsFromMmcif(cifFile) {
    const block = cifFile.blocks[0];
    if (!block)
        return [];
    const db = (0, schema_1.toDatabase)(mmcif_1.mmCIF_Schema, block);
    const { assembly_id } = db.pdbx_struct_assembly_gen;
    const ids = new Set();
    for (let i = 0, il = db.pdbx_struct_assembly_gen._rowCount; i < il; i++) {
        ids.add(assembly_id.value(i));
    }
    return Array.from(ids).sort();
}
/**
 * Return the sorted unique individual chain IDs for the given assembly in the first CIF block.
 */
function getAsymIdsFromMmcif(cifFile, assemblyId) {
    const block = cifFile.blocks[0];
    if (!block)
        return [];
    const db = (0, schema_1.toDatabase)(mmcif_1.mmCIF_Schema, block);
    const { assembly_id, asym_id_list } = db.pdbx_struct_assembly_gen;
    const ids = new Set();
    for (let i = 0, il = db.pdbx_struct_assembly_gen._rowCount; i < il; i++) {
        if (assembly_id.value(i) !== assemblyId)
            continue;
        for (const chain of asym_id_list.value(i))
            ids.add(chain);
    }
    return Array.from(ids).sort();
}
const EmptyTargets = new Map();
async function createParticleListFromMmcifAssembly(ctx, cifFile, options) {
    const block = cifFile.blocks[0];
    if (!block)
        throw new Error('CIF file contains no data blocks.');
    const variant = resolveVariant(block, options.variant);
    // The reference structures of the targets are built via the regular trajectory/model/structure path.
    const trajectory = options.resolveTargets === false
        ? undefined
        : await (0, mmcif_2.trajectoryFromMmCIF)(block, cifFile).runInContext(ctx);
    const built = variant === 'petworld'
        ? await buildPetworldParticleList(ctx, cifFile, block, options, trajectory ? await getModelTargets(ctx, trajectory) : EmptyTargets)
        : await buildCellpackStandardParticleList(ctx, cifFile, block, options, variant, trajectory ? await getChainTargets(ctx, trajectory) : EmptyTargets);
    if (built.targetMapping.size === 0)
        return built.list;
    return { ...built.list, targetMapping: built.targetMapping };
}
/**
 * Applying the operator of a particle to the centroid of its reference atoms gives a meaningful
 * position even when the operator has zero translation (pure rotation).
 */
async function getAtomSiteBounds(ctx, db, key) {
    const { Cartn_x, Cartn_y, Cartn_z, _rowCount } = db.atom_site;
    const updateChunk = 10000;
    const accums = new Map();
    for (let i = 0; i < _rowCount; i++) {
        const k = key(i);
        let acc = accums.get(k);
        if (!acc) {
            acc = { x: 0, y: 0, z: 0, n: 0, radiusSq: 0 };
            accums.set(k, acc);
        }
        acc.x += Cartn_x.value(i);
        acc.y += Cartn_y.value(i);
        acc.z += Cartn_z.value(i);
        acc.n++;
        if (i % updateChunk === 0 && ctx.shouldUpdate) {
            await ctx.update({ message: 'Calculating particle bounds', current: i, max: _rowCount * 2 });
        }
    }
    for (const acc of accums.values()) {
        acc.x /= acc.n;
        acc.y /= acc.n;
        acc.z /= acc.n;
    }
    for (let i = 0; i < _rowCount; i++) {
        const acc = accums.get(key(i));
        const dx = Cartn_x.value(i) - acc.x;
        const dy = Cartn_y.value(i) - acc.y;
        const dz = Cartn_z.value(i) - acc.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > acc.radiusSq)
            acc.radiusSq = d2;
        if (i % updateChunk === 0 && ctx.shouldUpdate) {
            await ctx.update({ message: 'Calculating particle bounds', current: _rowCount + i, max: _rowCount * 2 });
        }
    }
    const bounds = new Map();
    for (const [k, acc] of accums) {
        bounds.set(k, { center: linear_algebra_1.Vec3.create(acc.x, acc.y, acc.z), radius: Math.sqrt(acc.radiusSq) });
    }
    return bounds;
}
/**
 * The chains of the first model as individual reference structures, keyed by `label_asym_id`.
 * Used by the cellpack/standard variants, where each chain is instanced on its own.
 */
async function getChainTargets(ctx, trajectory) {
    const model = await mol_task_1.Task.resolveInContext(trajectory.getFrameAtIndex(0), ctx);
    const structure = structure_1.Structure.ofModel(model);
    const chainUnits = new Map();
    const l = structure_1.StructureElement.Location.create(structure);
    for (const unit of structure.units) {
        if (unit.elements.length === 0)
            continue;
        l.unit = unit;
        l.element = unit.elements[0];
        const asymId = structure_1.StructureProperties.chain.label_asym_id(l);
        const entry = chainUnits.get(asymId);
        if (entry) {
            entry.units.push(unit);
        }
        else {
            chainUnits.set(asymId, { units: [unit], entityId: structure_1.StructureProperties.chain.label_entity_id(l) });
        }
    }
    const targets = new Map();
    for (const [asymId, { units, entityId }] of chainUnits) {
        const chain = units.length === structure.units.length ? structure : structure_1.Structure.create(units, { label: asymId });
        targets.set(asymId, { structure: chain, entityId });
    }
    return targets;
}
/**
 * The models of the trajectory as individual reference structures, keyed by `pdbx_PDB_model_num`.
 * Used by the petworld variant, where each molecule type is stored as a separate model.
 */
async function getModelTargets(ctx, trajectory) {
    const targets = new Map();
    for (let i = 0, il = trajectory.frameCount; i < il; ++i) {
        const model = await mol_task_1.Task.resolveInContext(trajectory.getFrameAtIndex(i), ctx);
        targets.set(model.modelNum, structure_1.Structure.ofModel(model));
    }
    return targets;
}
function detectMmcifVariant(block) {
    var _a, _b;
    if (block.header.toLowerCase().includes('cellpack'))
        return 'cellpack';
    if ((_b = (_a = block.categories['pdbx_struct_assembly_gen']) === null || _a === void 0 ? void 0 : _a.getField('PDB_model_num')) === null || _b === void 0 ? void 0 : _b.isDefined)
        return 'petworld';
    return 'standard';
}
function resolveVariant(block, requested) {
    if (!requested || requested === 'auto')
        return detectMmcifVariant(block);
    return requested;
}
async function buildCellpackStandardParticleList(ctx, cifFile, block, options, variant, chainTargets) {
    var _a;
    const db = (0, schema_1.toDatabase)(mmcif_1.mmCIF_Schema, block);
    const { pdbx_struct_assembly_gen, pdbx_struct_oper_list } = db;
    if (pdbx_struct_oper_list._rowCount === 0) {
        throw new Error('CIF file contains no _pdbx_struct_oper_list entries.');
    }
    const operators = (0, operators_1.readParticleOperators)(block);
    const { assembly_id, oper_expression, asym_id_list } = pdbx_struct_assembly_gen;
    const asymFilter = ((_a = options.asymIds) === null || _a === void 0 ? void 0 : _a.length)
        ? new Set(options.asymIds)
        : undefined;
    const entries = [];
    let totalCount = 0;
    for (let i = 0, il = pdbx_struct_assembly_gen._rowCount; i < il; i++) {
        if (assembly_id.value(i) !== options.assemblyId)
            continue;
        const operList = (0, assembly_1.parseOperatorList)(oper_expression.value(i));
        const combinations = (0, operators_1.expandOperatorCombinations)(operList, operators);
        entries.push({ genIndex: i, combinations });
        const chainCount = asymFilter
            ? asym_id_list.value(i).filter(c => asymFilter.has(c)).length
            : asym_id_list.value(i).length;
        totalCount += chainCount * combinations.count;
    }
    if (totalCount === 0) {
        if (entries.length === 0) {
            throw new Error(`No _pdbx_struct_assembly_gen rows found for assembly '${options.assemblyId}'.`);
        }
        throw new Error(asymFilter !== undefined
            ? `No chains matched assembly '${options.assemblyId}' and asym IDs '${options.asymIds.join(', ')}'.`
            : `Assembly '${options.assemblyId}' has no expanded operators.`);
    }
    // In the 'standard' variant, the full description is used as the entity name with no compartment.
    // _entity.details holds the functional annotation of the entity, if any.
    // In the 'cellpack' variant, descriptions are dot-separated paths:
    //   compartment = all segments except the last  (e.g. "root.mge.surface.proteins")
    //   entity name = last segment                  (e.g. "MG_191_192_NAP")
    // CellPack entities whose penultimate segment is "fibers" use each assembly-gen row as
    // a separate ordered fiber. In the 'standard' variant, the full description is used as
    // the entity name with no compartment.
    const entityToCompartment = new Map();
    const entityToName = new Map();
    const fiberEntityIds = new Set();
    const entityToFunction = new Map();
    for (let i = 0, il = db.entity._rowCount; i < il; i++) {
        const entityId = db.entity.id.value(i);
        const desc = db.entity.pdbx_description.value(i).join(',');
        if (variant === 'cellpack') {
            const segments = desc.split('.');
            if (segments.length > 1) {
                entityToCompartment.set(entityId, segments.slice(0, -1).join('.'));
                entityToName.set(entityId, segments[segments.length - 1]);
                if (segments[segments.length - 2] === 'fibers')
                    fiberEntityIds.add(entityId);
            }
            else if (desc) {
                entityToName.set(entityId, desc);
            }
        }
        else {
            if (desc)
                entityToName.set(entityId, desc);
        }
        const details = db.entity.details.value(i);
        if (details)
            entityToFunction.set(entityId, details);
    }
    // Build unique compartment name → index map (populated lazily below).
    const compartmentNameToIdx = new Map();
    // Build unique entity name → index map (populated lazily below).
    const entityNameToIdx = new Map();
    const entityNameToFunction = new Map();
    const { label_asym_id: siteAsymId, label_entity_id: siteEntityId } = db.atom_site;
    const chainBounds = await getAtomSiteBounds(ctx, db, i => siteAsymId.value(i));
    const chainToEntityId = new Map();
    const updateChunk = 10000;
    for (let i = 0, il = db.atom_site._rowCount; i < il; i++) {
        const chain = siteAsymId.value(i);
        if (!chainToEntityId.has(chain))
            chainToEntityId.set(chain, siteEntityId.value(i));
        if (i % updateChunk === 0 && ctx.shouldUpdate) {
            await ctx.update({ message: 'Mapping particle chains', current: i, max: il });
        }
    }
    let fiberCount = 0;
    let fiberPointCount = 0;
    for (const entry of entries) {
        if (entry.combinations.count < 2)
            continue;
        for (const chain of asym_id_list.value(entry.genIndex)) {
            if (asymFilter && !asymFilter.has(chain))
                continue;
            const entityId = chainToEntityId.get(chain);
            if (entityId !== undefined && fiberEntityIds.has(entityId)) {
                fiberCount++;
                fiberPointCount += entry.combinations.count;
            }
        }
    }
    const keys = new Int32Array(totalCount);
    const targets = new Int32Array(totalCount);
    const compartments = new Int32Array(totalCount).fill(-1);
    const entities = new Int32Array(totalCount).fill(-1);
    const coordinates = new Float32Array(totalCount * 3);
    const rotations = new Float32Array(totalCount * 4);
    const radii = new Float32Array(totalCount);
    const fiberOffsets = new Int32Array(fiberCount + 1);
    const fiberIndices = new Int32Array(fiberPointCount);
    // Per-particle metadata for labels, kept as indices so no string is allocated per particle.
    const labelEntry = new Int32Array(totalCount);
    const labelCombo = new Int32Array(totalCount);
    const combined = (0, linear_algebra_1.Mat4)();
    const quaternion = (0, linear_algebra_1.Quat)();
    const centroid = (0, linear_algebra_1.Vec3)();
    const position = (0, linear_algebra_1.Vec3)();
    // Assign a unique target index per distinct chain ID.
    const chainToTargetIdx = new Map();
    let nextTargetIdx = 0;
    for (let ei = 0, eil = entries.length; ei < eil; ei++) {
        for (const chain of asym_id_list.value(entries[ei].genIndex)) {
            if (asymFilter && !asymFilter.has(chain))
                continue;
            if (!chainToTargetIdx.has(chain))
                chainToTargetIdx.set(chain, nextTargetIdx++);
        }
    }
    let count = 0;
    let fiberIndex = 0;
    let fiberPosition = 0;
    for (let ei = 0, eil = entries.length; ei < eil; ei++) {
        const entry = entries[ei];
        const chainGroup = asym_id_list.value(entry.genIndex);
        for (const chain of chainGroup) {
            if (asymFilter && !asymFilter.has(chain))
                continue;
            const bounds = chainBounds.get(chain);
            linear_algebra_1.Vec3.copy(centroid, bounds ? bounds.center : linear_algebra_1.Vec3.origin);
            const entityId = chainToEntityId.get(chain);
            const isFiber = entry.combinations.count >= 2 && entityId !== undefined && fiberEntityIds.has(entityId);
            for (let ci = 0, cil = entry.combinations.count; ci < cil; ci++) {
                (0, operators_1.composeOperatorCombination)(operators, entry.combinations, ci, combined);
                linear_algebra_1.Vec3.transformMat4(position, centroid, combined);
                linear_algebra_1.Quat.normalize(quaternion, linear_algebra_1.Quat.fromMat4(quaternion, combined));
                const cOffset = count * 3;
                coordinates[cOffset + 0] = position[0];
                coordinates[cOffset + 1] = position[1];
                coordinates[cOffset + 2] = position[2];
                const qOffset = count * 4;
                rotations[qOffset + 0] = quaternion[0];
                rotations[qOffset + 1] = quaternion[1];
                rotations[qOffset + 2] = quaternion[2];
                rotations[qOffset + 3] = quaternion[3];
                radii[count] = (bounds ? bounds.radius : 0) * linear_algebra_1.Mat4.getMaxScaleOnAxis(combined);
                keys[count] = count;
                targets[count] = chainToTargetIdx.get(chain);
                const compartmentName = entityId !== undefined ? entityToCompartment.get(entityId) : undefined;
                if (compartmentName !== undefined) {
                    if (!compartmentNameToIdx.has(compartmentName)) {
                        compartmentNameToIdx.set(compartmentName, compartmentNameToIdx.size);
                    }
                    compartments[count] = compartmentNameToIdx.get(compartmentName);
                }
                const entityName = entityId !== undefined ? entityToName.get(entityId) : undefined;
                if (entityName !== undefined) {
                    if (!entityNameToIdx.has(entityName)) {
                        entityNameToIdx.set(entityName, entityNameToIdx.size);
                        const fn = entityId !== undefined ? entityToFunction.get(entityId) : undefined;
                        if (fn !== undefined)
                            entityNameToFunction.set(entityName, fn);
                    }
                    entities[count] = entityNameToIdx.get(entityName);
                }
                labelEntry[count] = ei;
                labelCombo[count] = ci;
                if (isFiber)
                    fiberIndices[fiberPosition++] = count;
                count++;
                if (count % updateChunk === 0 && ctx.shouldUpdate) {
                    await ctx.update({ message: 'Building particles', current: count, max: totalCount });
                }
            }
            if (isFiber)
                fiberOffsets[++fiberIndex] = fiberPosition;
        }
    }
    if (ctx.shouldUpdate) {
        await ctx.update({ message: 'Building particles', current: count, max: totalCount });
    }
    // Build the chain mapping: target index → chain ID, and the reference structure of each target.
    const chainMapping = new Map();
    const targetMapping = new Map();
    for (const [chain, idx] of chainToTargetIdx) {
        chainMapping.set(idx, chain);
        const target = chainTargets.get(chain);
        if (target)
            targetMapping.set(idx, { kind: 'structure', structure: target.structure });
    }
    // Build compartmentInfo: compartment index → compartment info.
    const compartmentInfo = new Map();
    for (const [name, idx] of compartmentNameToIdx) {
        compartmentInfo.set(idx, { name });
    }
    // Build entityInfo: entity index → entity info.
    const entityInfo = new Map();
    for (const [name, idx] of entityNameToIdx) {
        entityInfo.set(idx, { name, function: entityNameToFunction.get(name) });
    }
    // Build targetInfo: target index → chain name and its (single, by construction) entity index.
    const targetInfo = new Map();
    for (const [chain, idx] of chainToTargetIdx) {
        const entityId = chainToEntityId.get(chain);
        const entityName = entityId !== undefined ? entityToName.get(entityId) : undefined;
        const entity = entityName !== undefined ? entityNameToIdx.get(entityName) : undefined;
        targetInfo.set(idx, { name: chain, entity });
    }
    const assemblyId = options.assemblyId;
    // Only the ids are captured below, so the label closure does not retain the matrix array.
    const operatorIds = operators.ids;
    const combinations = entries.map(e => e.combinations);
    return {
        list: {
            label: buildMmcifLabel(options.label, assemblyId),
            count,
            keys,
            targets,
            targetInfo,
            compartments: compartmentInfo.size > 0 ? compartments : undefined,
            compartmentInfo: compartmentInfo.size > 0 ? compartmentInfo : undefined,
            entities: entityInfo.size > 0 ? entities : undefined,
            entityInfo: entityInfo.size > 0 ? entityInfo : undefined,
            coordinates,
            rotations,
            radii,
            fibers: fiberCount > 0 ? { count: fiberCount, offsets: fiberOffsets, indices: fiberIndices } : undefined,
            getParticleLabel: (index) => {
                var _a;
                const entity = (_a = entityInfo.get(entities[index])) === null || _a === void 0 ? void 0 : _a.name;
                const chain = chainMapping.get(targets[index]);
                const opCombo = (0, operators_1.formatOperatorCombination)(operatorIds, combinations[labelEntry[index]], labelCombo[index]);
                return `#${index + 1} | ${entity} | chain ${chain} | ops ${opCombo}`;
            },
            sourceData: MmcifParticleFormat.create(cifFile),
            customProperties: new custom_property_1.CustomProperties(),
            _propertyData: Object.create(null),
        },
        targetMapping,
    };
}
async function buildPetworldParticleList(ctx, cifFile, block, options, modelTargets) {
    var _a;
    const db = (0, schema_1.toDatabase)(mmcif_1.mmCIF_Schema, block);
    const { pdbx_struct_assembly_gen, pdbx_struct_oper_list } = db;
    if (pdbx_struct_oper_list._rowCount === 0) {
        throw new Error('CIF file contains no _pdbx_struct_oper_list entries.');
    }
    const operators = (0, operators_1.readParticleOperators)(block);
    const { assembly_id, oper_expression } = pdbx_struct_assembly_gen;
    // PDB_model_num is a non-standard field absent from the typed mmCIF_Schema; read it via raw categories.
    const pdbModelNumField = block.categories['pdbx_struct_assembly_gen'].getField('PDB_model_num');
    // Read _pdbx_model.name for entity names (non-standard category; rows are in model order, 1-indexed).
    const pdbxModelName = (_a = block.categories['pdbx_model']) === null || _a === void 0 ? void 0 : _a.getField('name');
    const modelNumToName = new Map();
    if (pdbxModelName) {
        for (let i = 0, il = pdbxModelName.rowCount; i < il; i++) {
            modelNumToName.set(i + 1, pdbxModelName.str(i));
        }
    }
    const entries = [];
    let totalCount = 0;
    for (let i = 0, il = pdbx_struct_assembly_gen._rowCount; i < il; i++) {
        if (assembly_id.value(i) !== options.assemblyId)
            continue;
        const operList = (0, assembly_1.parseOperatorList)(oper_expression.value(i));
        const combinations = (0, operators_1.expandOperatorCombinations)(operList, operators);
        const modelNum = pdbModelNumField.int(i);
        entries.push({ genIndex: i, modelNum, combinations });
        totalCount += combinations.count;
    }
    if (totalCount === 0) {
        if (entries.length === 0) {
            throw new Error(`No _pdbx_struct_assembly_gen rows found for assembly '${options.assemblyId}'.`);
        }
        throw new Error(`Assembly '${options.assemblyId}' has no expanded operators.`);
    }
    // Map distinct PDB_model_num values (ascending) → 0-based trajectory model index.
    // mol* `TrajectoryFromMmCif` creates one model per distinct pdbx_PDB_model_num in ascending order,
    // so the rank of a model number equals its trajectory frame index.
    const distinctModelNums = Array.from(new Set(entries.map(e => e.modelNum))).sort((a, b) => a - b);
    const modelNumToIndex = new Map();
    distinctModelNums.forEach((mn, idx) => modelNumToIndex.set(mn, idx));
    // targetMapping: target ID (= trajectory model index) → the model's reference structure.
    const targetMapping = new Map();
    for (const [modelNum, idx] of modelNumToIndex) {
        const structure = modelTargets.get(modelNum);
        if (structure)
            targetMapping.set(idx, { kind: 'structure', structure });
    }
    const keys = new Int32Array(totalCount);
    const targets = new Int32Array(totalCount);
    const entities = new Int32Array(totalCount).fill(-1);
    const coordinates = new Float32Array(totalCount * 3);
    const rotations = new Float32Array(totalCount * 4);
    const radii = new Float32Array(totalCount);
    const labelEntry = new Int32Array(totalCount);
    const labelCombo = new Int32Array(totalCount);
    const entityNameToIdx = new Map();
    const { pdbx_PDB_model_num: siteModelNum } = db.atom_site;
    const modelBounds = await getAtomSiteBounds(ctx, db, i => siteModelNum.value(i));
    const combined = (0, linear_algebra_1.Mat4)();
    const quaternion = (0, linear_algebra_1.Quat)();
    const centroid = (0, linear_algebra_1.Vec3)();
    const position = (0, linear_algebra_1.Vec3)();
    const updateChunk = 10000;
    let count = 0;
    for (let ei = 0, eil = entries.length; ei < eil; ei++) {
        const entry = entries[ei];
        const targetIdx = modelNumToIndex.get(entry.modelNum); // 0-based trajectory model index
        const modelName = modelNumToName.get(entry.modelNum) || `Model ${entry.modelNum}`;
        const bounds = modelBounds.get(entry.modelNum);
        linear_algebra_1.Vec3.copy(centroid, bounds ? bounds.center : linear_algebra_1.Vec3.origin);
        for (let ci = 0, cil = entry.combinations.count; ci < cil; ci++) {
            (0, operators_1.composeOperatorCombination)(operators, entry.combinations, ci, combined);
            linear_algebra_1.Vec3.transformMat4(position, centroid, combined);
            linear_algebra_1.Quat.normalize(quaternion, linear_algebra_1.Quat.fromMat4(quaternion, combined));
            const cOffset = count * 3;
            coordinates[cOffset + 0] = position[0];
            coordinates[cOffset + 1] = position[1];
            coordinates[cOffset + 2] = position[2];
            const qOffset = count * 4;
            rotations[qOffset + 0] = quaternion[0];
            rotations[qOffset + 1] = quaternion[1];
            rotations[qOffset + 2] = quaternion[2];
            rotations[qOffset + 3] = quaternion[3];
            radii[count] = (bounds ? bounds.radius : 0) * linear_algebra_1.Mat4.getMaxScaleOnAxis(combined);
            keys[count] = count;
            targets[count] = targetIdx;
            if (!entityNameToIdx.has(modelName))
                entityNameToIdx.set(modelName, entityNameToIdx.size);
            entities[count] = entityNameToIdx.get(modelName);
            labelEntry[count] = ei;
            labelCombo[count] = ci;
            count++;
            if (count % updateChunk === 0 && ctx.shouldUpdate) {
                await ctx.update({ message: 'Building particles', current: count, max: totalCount });
            }
        }
    }
    if (ctx.shouldUpdate) {
        await ctx.update({ message: 'Building particles', current: count, max: totalCount });
    }
    // Build entityInfo: entity index → model name.
    const entityInfo = new Map();
    for (const [name, idx] of entityNameToIdx) {
        entityInfo.set(idx, { name });
    }
    // Build targetInfo: target index → model name and its (single, by construction) entity index.
    const targetInfo = new Map();
    for (const [modelNum, idx] of modelNumToIndex) {
        const modelName = modelNumToName.get(modelNum) || `Model ${modelNum}`;
        targetInfo.set(idx, { name: modelName, entity: entityNameToIdx.get(modelName) });
    }
    const assemblyId = options.assemblyId;
    // Only the ids are captured below, so the label closure does not retain the matrix array.
    const operatorIds = operators.ids;
    const combinations = entries.map(e => e.combinations);
    return {
        list: {
            label: buildMmcifLabel(options.label, assemblyId),
            count,
            keys,
            targets,
            targetInfo,
            entities: entityInfo.size > 0 ? entities : undefined,
            entityInfo: entityInfo.size > 0 ? entityInfo : undefined,
            coordinates,
            rotations,
            radii,
            getParticleLabel: (index) => {
                const entity = entityInfo.get(entities[index]).name;
                const opCombo = (0, operators_1.formatOperatorCombination)(operatorIds, combinations[labelEntry[index]], labelCombo[index]);
                return `#${index + 1} | ${entity} | ops ${opCombo}`;
            },
            sourceData: MmcifParticleFormat.create(cifFile),
            customProperties: new custom_property_1.CustomProperties(),
            _propertyData: Object.create(null),
        },
        targetMapping,
    };
}
function buildMmcifLabel(label, assemblyId) {
    const base = label || 'Particles';
    return assemblyId ? `${base} (assembly ${assemblyId})` : base;
}
var MmcifParticleFormat;
(function (MmcifParticleFormat) {
    function is(x) {
        return (x === null || x === void 0 ? void 0 : x.kind) === 'mmcif-particle';
    }
    MmcifParticleFormat.is = is;
    function create(cifFile) {
        return { kind: 'mmcif-particle', name: 'mmcif-particle', data: cifFile };
    }
    MmcifParticleFormat.create = create;
})(MmcifParticleFormat || (exports.MmcifParticleFormat = MmcifParticleFormat = {}));
