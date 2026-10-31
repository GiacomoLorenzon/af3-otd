/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Quat, Vec3 } from '../../mol-math/linear-algebra.js';
import { Euler } from '../../mol-math/linear-algebra/3d/euler.js';
import { Particle } from '../../mol-model/particles/particle-list.js';
import { CustomProperties } from '../../mol-model/custom-property.js';
import { SimulariumAgentBuffer as AB, SimulariumMinValuesPerAgent as MIN_VALUES_PER_AGENT, SimulariumVisType } from '../../mol-io/reader/simularium/schema.js';
import { objectForEach } from '../../mol-util/object.js';
import { Box3D } from '../../mol-math/geometry/primitives/box3d.js';
import { Sphere3D } from '../../mol-math/geometry/primitives/sphere3d.js';
import { Cell } from '../../mol-math/geometry/spacegroup/cell.js';
/** Conversion factor from a Simularium spatial unit name to angstrom. */
function spatialUnitToAngstrom(name) {
    if (!name)
        return 1;
    switch (name.toLowerCase().trim()) {
        case 'm':
        case 'meter':
        case 'meters': return 1e10;
        case 'cm':
        case 'centimeter':
        case 'centimeters': return 1e8;
        case 'mm':
        case 'millimeter':
        case 'millimeters': return 1e7;
        case 'um':
        case 'µm':
        case 'micron':
        case 'microns':
        case 'micrometer':
        case 'micrometers': return 1e4;
        case 'nm':
        case 'nanometer':
        case 'nanometers': return 10;
        case 'a':
        case 'å':
        case 'ang':
        case 'angstrom':
        case 'angstroms': return 1;
        case 'pm':
        case 'picometer':
        case 'picometers': return 0.01;
        default: return 1;
    }
}
function resolveScale(file, scale) {
    var _a;
    if (scale && scale > 0)
        return scale;
    const units = file.trajectoryInfo.spatialUnits;
    return ((_a = units === null || units === void 0 ? void 0 : units.magnitude) !== null && _a !== void 0 ? _a : 1) * spatialUnitToAngstrom(units === null || units === void 0 ? void 0 : units.name);
}
/** Number of particles a single agent contributes (and whether it forms a fiber). */
function agentParticleCount(visType, nSubpoints) {
    if (visType === SimulariumVisType.FIBER) {
        const fiberPoints = Math.floor(nSubpoints / 3);
        if (fiberPoints >= 2)
            return { particles: fiberPoints, fiberPoints };
    }
    return { particles: 1, fiberPoints: 0 };
}
function createSimulariumEntityContext(file) {
    const typeIdToEntityIdx = new Map();
    const entityInfo = new Map();
    const targetInfo = new Map();
    if (file.trajectoryInfo.typeMapping) {
        objectForEach(file.trajectoryInfo.typeMapping, (value, key) => {
            const typeId = Number(key);
            const entityIdx = typeIdToEntityIdx.size;
            typeIdToEntityIdx.set(typeId, entityIdx);
            entityInfo.set(entityIdx, { name: value.name });
            targetInfo.set(typeId, { name: value.name, entity: entityIdx });
        });
    }
    return { typeIdToEntityIdx, entityInfo, targetInfo };
}
function createParticleListFromSimulariumWithContext(file, options, entityContext) {
    const { trajectoryInfo, frames } = file;
    if (frames.length === 0)
        throw new Error('Simularium file contains no frames.');
    const frameIndex = Math.max(0, Math.min(options.frameIndex | 0, frames.length - 1));
    const frame = frames[frameIndex];
    const scale = resolveScale(file, options.scale);
    const typeFilter = options.typeFilter && options.typeFilter.length > 0
        ? new Set(options.typeFilter)
        : undefined;
    const buf = frame.data;
    const bufLen = buf.length;
    // Pass 1: determine particle, fiber, and fiber-point counts.
    let particleCount = 0;
    let fiberCount = 0;
    let fiberPointCount = 0;
    for (let j = 0; j + MIN_VALUES_PER_AGENT <= bufLen;) {
        const visType = buf[j + AB.VIS_TYPE];
        const typeId = buf[j + AB.TYPE_ID] | 0;
        const nSub = buf[j + AB.N_SUBPOINTS] | 0;
        if (!typeFilter || typeFilter.has(typeId)) {
            const { particles, fiberPoints } = agentParticleCount(visType, nSub);
            particleCount += particles;
            if (fiberPoints > 0) {
                fiberCount += 1;
                fiberPointCount += fiberPoints;
            }
        }
        j += MIN_VALUES_PER_AGENT + nSub;
    }
    if (particleCount === 0) {
        throw new Error(typeFilter
            ? 'No Simularium agents matched the selected agent types.'
            : 'No Simularium agents were found in the selected frame.');
    }
    const keys = new Int32Array(particleCount);
    const targets = new Int32Array(particleCount);
    const coordinates = new Float32Array(particleCount * 3);
    const rotations = new Float32Array(particleCount * 4);
    const radii = new Float32Array(particleCount);
    const entities = new Int32Array(particleCount);
    const fiberOffsets = new Int32Array(fiberCount + 1);
    const fiberIndices = new Int32Array(fiberPointCount);
    // Per-particle source info for labels.
    const particleTypeId = new Int32Array(particleCount);
    const particleInstanceId = new Float64Array(particleCount);
    const { typeIdToEntityIdx, entityInfo, targetInfo } = entityContext;
    const typeName = (t) => { var _a, _b, _c; return (_c = (_b = (_a = trajectoryInfo.typeMapping) === null || _a === void 0 ? void 0 : _a[String(t)]) === null || _b === void 0 ? void 0 : _b.name) !== null && _c !== void 0 ? _c : `type ${t}`; };
    const entityIndexOf = (t) => {
        let idx = typeIdToEntityIdx.get(t);
        if (idx === undefined) {
            idx = typeIdToEntityIdx.size;
            typeIdToEntityIdx.set(t, idx);
            entityInfo.set(idx, { name: typeName(t) });
            targetInfo.set(t, { name: typeName(t), entity: idx });
        }
        return idx;
    };
    const euler = Euler();
    const quat = Quat.identity();
    const local = Vec3();
    // memoized euler → quat conversion state; zero rotation (the common case) and runs of
    // identical angles skip the trig in Quat.fromEuler. quat starts as identity for (0, 0, 0).
    let lastRx = 0, lastRy = 0, lastRz = 0;
    let count = 0;
    let fiberIdx = 0;
    let fiberPos = 0;
    for (let j = 0; j + MIN_VALUES_PER_AGENT <= bufLen;) {
        const visType = buf[j + AB.VIS_TYPE];
        const instanceId = buf[j + AB.INSTANCE_ID];
        const typeId = buf[j + AB.TYPE_ID] | 0;
        const px = buf[j + AB.POS_X], py = buf[j + AB.POS_Y], pz = buf[j + AB.POS_Z];
        const rx = buf[j + AB.ROT_X], ry = buf[j + AB.ROT_Y], rz = buf[j + AB.ROT_Z];
        const radius = buf[j + AB.RADIUS];
        const nSub = buf[j + AB.N_SUBPOINTS] | 0;
        const subStart = j + MIN_VALUES_PER_AGENT;
        if (!typeFilter || typeFilter.has(typeId)) {
            const entityIdx = entityIndexOf(typeId);
            const { fiberPoints } = agentParticleCount(visType, nSub);
            if (fiberPoints > 0) {
                // FIBER agent: explode each subpoint into its own particle (rendered as a sphere).
                if (rx !== lastRx || ry !== lastRy || rz !== lastRz) {
                    euler[0] = rx;
                    euler[1] = ry;
                    euler[2] = rz;
                    Quat.fromEuler(quat, euler, 'XYZ');
                    lastRx = rx;
                    lastRy = ry;
                    lastRz = rz;
                }
                fiberOffsets[fiberIdx] = fiberPos;
                for (let s = 0; s < fiberPoints; ++s) {
                    const so = subStart + s * 3;
                    Vec3.set(local, buf[so + 0], buf[so + 1], buf[so + 2]);
                    Vec3.transformQuat(local, local, quat);
                    const cOffset = count * 3;
                    coordinates[cOffset + 0] = (px + local[0]) * scale;
                    coordinates[cOffset + 1] = (py + local[1]) * scale;
                    coordinates[cOffset + 2] = (pz + local[2]) * scale;
                    const qOffset = count * 4;
                    rotations[qOffset + 3] = 1; // identity for subpoint spheres
                    radii[count] = radius * scale;
                    entities[count] = entityIdx;
                    targets[count] = typeId; // target id = agent type id (per-type reference geometry)
                    keys[count] = count;
                    particleTypeId[count] = typeId;
                    particleInstanceId[count] = instanceId;
                    fiberIndices[fiberPos++] = count;
                    ++count;
                }
                fiberOffsets[++fiberIdx] = fiberPos;
            }
            else {
                // DEFAULT agent (or fiber without subpoints): a single particle at the agent position.
                if (rx !== lastRx || ry !== lastRy || rz !== lastRz) {
                    euler[0] = rx;
                    euler[1] = ry;
                    euler[2] = rz;
                    Quat.fromEuler(quat, euler, 'XYZ');
                    lastRx = rx;
                    lastRy = ry;
                    lastRz = rz;
                }
                const cOffset = count * 3;
                coordinates[cOffset + 0] = px * scale;
                coordinates[cOffset + 1] = py * scale;
                coordinates[cOffset + 2] = pz * scale;
                const qOffset = count * 4;
                rotations[qOffset + 0] = quat[0];
                rotations[qOffset + 1] = quat[1];
                rotations[qOffset + 2] = quat[2];
                rotations[qOffset + 3] = quat[3];
                radii[count] = radius * scale;
                entities[count] = entityIdx;
                targets[count] = typeId; // target id = agent type id (per-type reference geometry)
                keys[count] = count;
                particleTypeId[count] = typeId;
                particleInstanceId[count] = instanceId;
                ++count;
            }
        }
        j += MIN_VALUES_PER_AGENT + nSub;
    }
    const title = trajectoryInfo.trajectoryTitle;
    const label = title ? `${title} (frame ${frame.frameNumber})` : `Simularium particles (frame ${frame.frameNumber})`;
    // the simulation box is an orthogonal (rectangular) cell centered on the origin
    const cell = trajectoryInfo.size
        ? Cell.create(Vec3.create(trajectoryInfo.size.x * scale, trajectoryInfo.size.y * scale, trajectoryInfo.size.z * scale), Vec3.create(Math.PI / 2, Math.PI / 2, Math.PI / 2))
        : undefined;
    const particleList = {
        label,
        count,
        keys,
        targets,
        targetInfo,
        targetMapping: options.targets,
        entities,
        entityInfo,
        coordinates,
        rotations,
        radii,
        cell,
        fibers: fiberCount > 0 ? { count: fiberCount, offsets: fiberOffsets, indices: fiberIndices } : undefined,
        getParticleLabel: (index) => {
            const t = particleTypeId[index];
            const id = particleInstanceId[index];
            return `#${index + 1} | ${typeName(t)} | id ${id}`;
        },
        sourceData: SimulariumFormat.create(file),
        customProperties: new CustomProperties(),
        _propertyData: Object.create(null),
    };
    // set the particle boundary to the size of the simulation box if available
    if (trajectoryInfo.size) {
        const { x, y, z } = trajectoryInfo.size;
        let maxRadius = 0;
        for (let i = 0; i < count; ++i) {
            if (radii[i] > maxRadius)
                maxRadius = radii[i];
        }
        // box around origin with the given size, scaled to angstrom
        const box = Box3D.create(Vec3.create(-x * scale / 2 - maxRadius, -y * scale / 2 - maxRadius, -z * scale / 2 - maxRadius), Vec3.create(x * scale / 2 + maxRadius, y * scale / 2 + maxRadius, z * scale / 2 + maxRadius));
        const sphere = Sphere3D.fromBox3D(Sphere3D(), box);
        const boundary = { box, sphere };
        Particle.setBoundary(particleList, boundary);
    }
    return particleList;
}
export function createParticleListFromSimularium(file, options) {
    return createParticleListFromSimulariumWithContext(file, options, createSimulariumEntityContext(file));
}
/** Lazy `ParticleTrajectory` backed by a `SimulariumFile`. Converts frames on demand. */
class SimulariumParticleTrajectory {
    getFrameAtIndex(i) {
        return createParticleListFromSimulariumWithContext(this.file, {
            frameIndex: i,
            scale: this.options.scale && this.options.scale > 0 ? this.options.scale : void 0,
            typeFilter: this.options.typeFilter,
            targets: this.targets,
        }, this.entityContext);
    }
    constructor(file, options, targets) {
        this.file = file;
        this.options = options;
        this.targets = targets;
        this.frameCount = file.frames.length;
        this.entityContext = createSimulariumEntityContext(file);
        this.representative = this.getFrameAtIndex(0);
    }
}
/**
 * Create a lazy `ParticleTrajectory` from a `SimulariumFile`. Frames are converted on demand;
 * the reference geometries (if any) are resolved once and shared by all frames.
 */
export async function createSimulariumParticleTrajectory(file, options = {}) {
    let targets = options.targets;
    if (options.resolveGeometry) {
        const resolved = await resolveSimulariumTargets(file, options.resolveGeometry);
        if (targets)
            for (const [id, target] of targets)
                resolved.set(id, target);
        targets = resolved;
    }
    return new SimulariumParticleTrajectory(file, options, targets && targets.size > 0 ? targets : undefined);
}
/** Resolve all external agent geometries of a file into a target id → target map. */
export async function resolveSimulariumTargets(file, resolve) {
    const targets = new Map();
    for (const geometry of getSimulariumAgentGeometries(file)) {
        const target = await resolve(geometry);
        if (target)
            targets.set(geometry.id, target);
    }
    return targets;
}
/** Return the number of frames available in the file. */
export function getSimulariumFrameCount(file) {
    return file.frames.length;
}
/** Return the agent types declared in `typeMapping`, sorted by id. */
export function getSimulariumAgentTypeNames(file) {
    var _a, _b, _c;
    const out = [];
    const typeMapping = (_a = file.trajectoryInfo.typeMapping) !== null && _a !== void 0 ? _a : {};
    for (const key of Object.keys(typeMapping)) {
        const id = Number(key);
        if (!Number.isFinite(id))
            continue;
        out.push({ id, name: (_c = (_b = typeMapping[key]) === null || _b === void 0 ? void 0 : _b.name) !== null && _c !== void 0 ? _c : `type ${id}` });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}
/**
 * Return the agent types whose `geometry` references an external PDB structure or
 * OBJ mesh (i.e. `displayType` is `PDB` or `OBJ` and a `url` is given), sorted by id.
 */
export function getSimulariumAgentGeometries(file) {
    var _a, _b, _c;
    const out = [];
    const typeMapping = (_a = file.trajectoryInfo.typeMapping) !== null && _a !== void 0 ? _a : {};
    for (const key of Object.keys(typeMapping)) {
        const id = Number(key);
        if (!Number.isFinite(id))
            continue;
        const entry = typeMapping[key];
        const geometry = entry === null || entry === void 0 ? void 0 : entry.geometry;
        if (!(geometry === null || geometry === void 0 ? void 0 : geometry.url))
            continue;
        const displayType = ((_b = geometry.displayType) !== null && _b !== void 0 ? _b : '').toUpperCase();
        if (displayType !== 'PDB' && displayType !== 'OBJ')
            continue;
        out.push({ id, name: (_c = entry === null || entry === void 0 ? void 0 : entry.name) !== null && _c !== void 0 ? _c : `type ${id}`, displayType, url: geometry.url, color: geometry.color });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}
/**
 * Return the agent types whose `geometry.displayType` is `SPHERE`, sorted by id.
 * These are agents that are rendered as spheres and can be associated with an
 * external structure file matched by file base name against the agent type name.
 */
export function getSimulariumSphereAgentTypes(file) {
    var _a, _b, _c, _d;
    const out = [];
    const typeMapping = (_a = file.trajectoryInfo.typeMapping) !== null && _a !== void 0 ? _a : {};
    for (const key of Object.keys(typeMapping)) {
        const id = Number(key);
        if (!Number.isFinite(id))
            continue;
        const entry = typeMapping[key];
        const displayType = ((_c = (_b = entry === null || entry === void 0 ? void 0 : entry.geometry) === null || _b === void 0 ? void 0 : _b.displayType) !== null && _c !== void 0 ? _c : '').toUpperCase();
        if (displayType !== 'SPHERE')
            continue;
        out.push({ id, name: (_d = entry === null || entry === void 0 ? void 0 : entry.name) !== null && _d !== void 0 ? _d : `type ${id}` });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}
/**
 * Resolve the spatial scale factor (to angstrom) for a Simularium file, mirroring the
 * conversion applied to particle coordinates and radii. A `scale <= 0` (or omitted)
 * auto-derives the factor from `trajectoryInfo.spatialUnits`.
 */
export function getSimulariumSpatialScale(file, scale) {
    return resolveScale(file, scale);
}
//
export { SimulariumFormat };
var SimulariumFormat;
(function (SimulariumFormat) {
    function is(x) {
        return (x === null || x === void 0 ? void 0 : x.kind) === 'simularium';
    }
    SimulariumFormat.is = is;
    function create(simularium) {
        return { kind: 'simularium', name: 'simularium', data: simularium };
    }
    SimulariumFormat.create = create;
})(SimulariumFormat || (SimulariumFormat = {}));
