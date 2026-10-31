"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ZeroCullSegment = void 0;
exports.createFrame = createFrame;
exports.createSegmentedMdbList = createSegmentedMdbList;
exports.createRenderable = createRenderable;
exports.createClipInfoCache = createClipInfoCache;
exports.createComputeRenderable = createComputeRenderable;
const value_cell_1 = require("../mol-util/value-cell.js");
const id_factory_1 = require("../mol-util/id-factory.js");
const interpolate_1 = require("../mol-math/interpolate.js");
const frustum3d_1 = require("../mol-math/geometry/primitives/frustum3d.js");
const plane3d_1 = require("../mol-math/geometry/primitives/plane3d.js");
const sphere3d_1 = require("../mol-math/geometry/primitives/sphere3d.js");
const vec4_1 = require("../mol-math/linear-algebra/3d/vec4.js");
const debug_1 = require("../mol-util/debug.js");
const clip_1 = require("../mol-util/clip.js");
// avoiding namespace lookup improved performance in Chrome (Aug 2020)
const p3distanceToPoint = plane3d_1.Plane3D.distanceToPoint;
const f3intersectsSphere3D = frustum3d_1.Frustum3D.intersectsSphere3D;
const f3containsSphere3D = frustum3d_1.Frustum3D.containsSphere3D;
const s3fromArray = sphere3d_1.Sphere3D.fromArray;
const getNextRenderableId = (0, id_factory_1.idFactory)();
/** Mint a new frame token - call this whenever an owner starts a new logical "frame". */
function createFrame() {
    return {};
}
function getMdbData(cellCount, mdbData) {
    if (mdbData && mdbData.instanceCounts.length >= cellCount) {
        return mdbData;
    }
    else {
        return {
            firsts: new Int32Array(cellCount),
            counts: new Int32Array(cellCount),
            offsets: new Int32Array(cellCount),
            instanceCounts: new Int32Array(cellCount),
            baseVertices: new Int32Array(cellCount),
            baseInstances: new Uint32Array(cellCount),
            count: 0,
            uniforms: [],
        };
    }
}
exports.ZeroCullSegment = { first: 0, offset: 0, instanceBase: 0 };
function createSegmentedMdbList() {
    const list = [];
    let lodLevelsVersion = -1;
    const s = (0, sphere3d_1.Sphere3D)();
    // flattened lod tuples, avoids nested array loads in the hot cell loop
    const lodMin = [];
    const lodMax = [];
    const lodCount = [];
    function prepare(lodCell, capacity, segmented) {
        const lodLevels = lodCell === null || lodCell === void 0 ? void 0 : lodCell.ref.value;
        const hasLodLevels = !!lodLevels && lodLevels.length > 0;
        const levelCount = hasLodLevels ? lodLevels.length : 1;
        // segmented (merged) items also carry a per-instance `aSegmentLod`
        // (up to 4 levels) - members' scales can differ, unlike min/max/overlap
        const uniformCount = segmented ? 2 : 1;
        list.length = levelCount;
        const uniformsNeedUpdate = hasLodLevels && lodCell.ref.version !== lodLevelsVersion;
        for (let j = 0; j < levelCount; ++j) {
            list[j] = getMdbData(capacity, list[j]);
            list[j].count = 0;
            if (hasLodLevels) {
                const l = list[j];
                let created = false;
                if (l.uniforms.length !== uniformCount) {
                    l.uniforms.length = uniformCount;
                    l.uniforms[0] = ['uLod', value_cell_1.ValueCell.create((0, vec4_1.Vec4)())];
                    if (segmented)
                        l.uniforms[1] = ['uLodLevel', value_cell_1.ValueCell.create(Math.min(j, 3))];
                    created = true;
                }
                if (uniformsNeedUpdate || created) {
                    value_cell_1.ValueCell.update(l.uniforms[0][1], vec4_1.Vec4.set(l.uniforms[0][1].ref.value, lodLevels[j][0], lodLevels[j][1], lodLevels[j][2], lodLevels[j][4]));
                }
            }
            else {
                list[j].uniforms.length = 0;
            }
        }
        if (uniformsNeedUpdate)
            lodLevelsVersion = lodCell.ref.version;
        return hasLodLevels ? lodLevels : undefined;
    }
    function emit(l, first, offset, count, instanceCount, baseInstance) {
        const o = l.count;
        if (o > 0 && l.firsts[o - 1] === first && l.offsets[o - 1] === offset && l.counts[o - 1] === count && l.baseInstances[o - 1] + l.instanceCounts[o - 1] === baseInstance) {
            l.instanceCounts[o - 1] += instanceCount;
        }
        else {
            l.firsts[o] = first;
            l.offsets[o] = offset;
            l.counts[o] = count;
            l.instanceCounts[o] = instanceCount;
            l.baseInstances[o] = baseInstance;
            l.count += 1;
        }
    }
    function cullSegment(values, segment, lodLevels, cameraPlane, frustum, isOccluded, stats, wholeSegmentFallback) {
        const drawCount = values.drawCount.ref.value;
        const instanceCount = values.instanceCount.ref.value;
        if (drawCount === 0 || instanceCount === 0)
            return false;
        const { first, offset, instanceBase } = segment;
        const [minDistance, maxDistance] = values.uLod.ref.value;
        const hasLod = minDistance !== 0 || maxDistance !== 0;
        const grid = values.instanceGrid.ref.value;
        const levelCount = lodLevels ? lodLevels.length : 0;
        for (let j = 0; j < levelCount; ++j) {
            lodMin[j] = lodLevels[j][0];
            lodMax[j] = lodLevels[j][1];
            lodCount[j] = lodLevels[j][3];
        }
        if (grid.cellSize <= 1) {
            if (!wholeSegmentFallback)
                return false;
            // no instance grid for this segment, cull it as a whole
            const b = values.boundingSphere.ref.value;
            const d = p3distanceToPoint(cameraPlane, b.center);
            if (hasLod && (d + b.radius < minDistance || d - b.radius > maxDistance)) {
                if (debug_1.isTimingMode)
                    stats.culled.lod += instanceCount;
                return true;
            }
            if (!f3intersectsSphere3D(frustum, b)) {
                if (debug_1.isTimingMode)
                    stats.culled.frustum += instanceCount;
                return true;
            }
            if (isOccluded !== null && isOccluded(b)) {
                if (debug_1.isTimingMode)
                    stats.culled.occlusion += instanceCount;
                return true;
            }
            if (lodLevels) {
                // no per-cell distance to decimate by here, so draw full detail for
                // whichever level(s) match (keeps the level's uLod min/max/overlap
                // fade correct, matches the plain render path's full-detail draw for
                // ungridded objects, see the `cellSize <= 1` bail in createRenderable's cull)
                for (let j = 0, jl = lodLevels.length; j < jl; ++j) {
                    if (d + b.radius < lodLevels[j][0] || d - b.radius > lodLevels[j][1])
                        continue;
                    emit(list[j], first, offset, drawCount, instanceCount, instanceBase);
                }
            }
            else {
                emit(list[0], first, offset, drawCount, instanceCount, instanceBase);
            }
            return true;
        }
        const { cellOffsets, cellSpheres, batchOffsets, batchSpheres, batchCount, batchSize } = grid;
        const checkCellOccludedDistance = 2 * batchSize;
        for (let k = 0; k < batchCount; ++k) {
            // batchCell is serial after the grid reorder, cells of a batch are consecutive
            const cBegin = batchOffsets[k];
            const cEnd = batchOffsets[k + 1];
            const cCount = cEnd - cBegin;
            if (cCount === 0)
                continue;
            s3fromArray(s, batchSpheres, k * 4);
            const bd = p3distanceToPoint(cameraPlane, s.center);
            if (hasLod && (bd + s.radius < minDistance || bd - s.radius > maxDistance)) {
                if (debug_1.isTimingMode) {
                    stats.culled.lod += cellOffsets[cEnd] - cellOffsets[cBegin];
                }
                continue;
            }
            if (!f3intersectsSphere3D(frustum, s)) {
                if (debug_1.isTimingMode) {
                    stats.culled.frustum += cellOffsets[cEnd] - cellOffsets[cBegin];
                }
                continue;
            }
            if (isOccluded !== null && isOccluded(s)) {
                if (debug_1.isTimingMode) {
                    stats.culled.occlusion += cellOffsets[cEnd] - cellOffsets[cBegin];
                }
                continue;
            }
            if (cCount === 1) {
                // single-cell batch: cell sphere equals batch sphere by construction
                // (see calcTopGrid), re-testing it per-cell would be redundant
                const begin = cellOffsets[cBegin];
                const count = cellOffsets[cBegin + 1] - begin;
                if (count === 0)
                    continue;
                if (lodLevels) {
                    const dMax = bd + s.radius;
                    const dMin = bd - s.radius;
                    for (let j = 0; j < levelCount; ++j) {
                        if (dMax < lodMin[j] || dMin > lodMax[j])
                            continue;
                        emit(list[j], first, offset, lodCount[j], count, instanceBase + begin);
                    }
                }
                else {
                    emit(list[0], first, offset, drawCount, count, instanceBase + begin);
                }
                continue;
            }
            // cells of a fully contained batch don't need frustum tests
            const batchContained = f3containsSphere3D(frustum, s);
            for (let c = cBegin; c < cEnd; ++c) {
                const begin = cellOffsets[c];
                const end = cellOffsets[c + 1];
                const count = end - begin;
                if (count === 0)
                    continue;
                s3fromArray(s, cellSpheres, c * 4);
                const d = p3distanceToPoint(cameraPlane, s.center);
                if (hasLod && (d + s.radius < minDistance || d - s.radius > maxDistance)) {
                    if (debug_1.isTimingMode)
                        stats.culled.lod += count;
                    continue;
                }
                if (!batchContained && !f3intersectsSphere3D(frustum, s)) {
                    if (debug_1.isTimingMode)
                        stats.culled.frustum += count;
                    continue;
                }
                if (isOccluded !== null && d - s.radius < checkCellOccludedDistance && isOccluded(s)) {
                    if (debug_1.isTimingMode)
                        stats.culled.occlusion += count;
                    continue;
                }
                if (lodLevels) {
                    const dMax = d + s.radius;
                    const dMin = d - s.radius;
                    for (let j = 0; j < levelCount; ++j) {
                        if (dMax < lodMin[j] || dMin > lodMax[j])
                            continue;
                        emit(list[j], first, offset, lodCount[j], count, instanceBase + begin);
                    }
                }
                else {
                    emit(list[0], first, offset, drawCount, count, instanceBase + begin);
                }
            }
        }
        return true;
    }
    function fullSegment(values, segment, lodLevels) {
        const drawCount = values.drawCount.ref.value;
        const instanceCount = values.instanceCount.ref.value;
        if (drawCount === 0 || instanceCount === 0)
            return;
        if (lodLevels) {
            for (let j = 0, jl = lodLevels.length; j < jl; ++j) {
                emit(list[j], segment.first, segment.offset, lodLevels[j][3], instanceCount, segment.instanceBase);
            }
        }
        else {
            emit(list[0], segment.first, segment.offset, drawCount, instanceCount, segment.instanceBase);
        }
    }
    function cullSimpleSegment(values, segment, lodLevels, d, radius, scale) {
        if (values.drawCount.ref.value === 0 || values.instanceCount.ref.value === 0)
            return;
        for (let j = 0, jl = lodLevels.length; j < jl; ++j) {
            if (d + radius < lodLevels[j][1] * scale) {
                emit(list[j], segment.first, segment.offset, lodLevels[j][3], values.instanceCount.ref.value, segment.instanceBase);
                break;
            }
        }
    }
    return { list, prepare, append: emit, cullSegment, fullSegment, cullSimpleSegment };
}
function createRenderable(renderItem, values, state) {
    const id = getNextRenderableId();
    const mdb = createSegmentedMdbList();
    const clipInfo = createClipInfoCache(values);
    let cullEnabled = false;
    let lastCullFrame;
    return {
        id,
        materialId: renderItem.materialId,
        values,
        state,
        cull: (cameraPlane, frustum, isOccluded, stats, frame) => {
            // skip recomputation if this renderable was already culled for the current frame
            if (frame === lastCullFrame) {
                stats.cacheHits.cull++;
                return;
            }
            cullEnabled = false;
            if (values.drawCount.ref.value === 0)
                return;
            if (values.instanceCount.ref.value === 0)
                return;
            if (values.instanceGrid.ref.value.cellSize <= 1)
                return;
            const lodLevels = mdb.prepare(values.lodLevels, values.instanceGrid.ref.value.cellCount, false);
            mdb.cullSegment(values, exports.ZeroCullSegment, lodLevels, cameraPlane, frustum, isOccluded, stats, false);
            cullEnabled = true;
            lastCullFrame = frame;
        },
        uncull: () => {
            cullEnabled = false;
            lastCullFrame = undefined;
        },
        cullSimple: (d, radius, scale) => {
            cullEnabled = false;
            const lodLevels = mdb.prepare(values.lodLevels, Math.max(1, values.instanceGrid.ref.value.cellCount), false);
            if (!lodLevels)
                return;
            mdb.cullSimpleSegment(values, exports.ZeroCullSegment, lodLevels, d, radius, scale);
            cullEnabled = true;
        },
        render: (variant, sharedTexturesCount) => {
            if (values.uAlpha && values.alpha) {
                value_cell_1.ValueCell.updateIfChanged(values.uAlpha, (0, interpolate_1.clamp)(values.alpha.ref.value * state.alphaFactor, 0, 1));
            }
            renderItem.render(variant, sharedTexturesCount, cullEnabled ? mdb.list : undefined);
        },
        getClipInfo: clipInfo.get,
        getByteCount: () => renderItem.getByteCount(),
        getProgram: (variant) => renderItem.getProgram(variant),
        setTransparency: (transparency) => renderItem.setTransparency(transparency),
        update: () => {
            renderItem.update();
            lastCullFrame = undefined;
        },
        dispose: () => renderItem.destroy()
    };
}
function updateClipInfo(info, values) {
    var _a;
    const { objects, planes, capIndices } = info;
    objects.count = values.dClipObjectCount.ref.value;
    objects.type = values.uClipObjectType.ref.value;
    objects.invert = values.uClipObjectInvert.ref.value;
    objects.position = values.uClipObjectPosition.ref.value;
    objects.rotation = values.uClipObjectRotation.ref.value;
    objects.scale = values.uClipObjectScale.ref.value;
    objects.transform = values.uClipObjectTransform.ref.value;
    capIndices.length = 0;
    if (values.dClipVariant.ref.value !== 'pixel')
        return;
    const boundingSphere = values.boundingSphere.ref.value;
    for (let i = 0; i < objects.count; ++i) {
        if (objects.type[i] === clip_1.Clip.Type.plane)
            clip_1.Clip.getPlane((_a = planes[i]) !== null && _a !== void 0 ? _a : (planes[i] = (0, plane3d_1.Plane3D)()), objects, i);
        if (clip_1.Clip.canIntersectSphere(objects, i, boundingSphere))
            capIndices.push(i);
    }
}
function createClipInfoCache(values) {
    const cells = [
        values.dClipObjectCount, values.dClipVariant, values.boundingSphere,
        values.uClipObjectType, values.uClipObjectInvert, values.uClipObjectPosition,
        values.uClipObjectRotation, values.uClipObjectScale, values.uClipObjectTransform,
    ];
    const versions = cells.map(() => -1);
    const info = {
        objects: { count: 0, type: [], invert: [], position: [], rotation: [], scale: [], transform: [] },
        planes: [],
        capIndices: [],
    };
    function get() {
        if (values.dClipObjectCount.ref.value === 0)
            return;
        let changed = false;
        for (let i = 0, il = cells.length; i < il; ++i) {
            const version = cells[i].ref.version;
            if (version !== versions[i]) {
                versions[i] = version;
                changed = true;
            }
        }
        if (changed)
            updateClipInfo(info, values);
        return info;
    }
    return { get };
}
function createComputeRenderable(renderItem, values) {
    return {
        id: getNextRenderableId(),
        values,
        render: () => {
            renderItem.getProgram('compute').finalize(true);
            renderItem.render('compute', 0);
        },
        update: () => renderItem.update(),
        dispose: () => renderItem.destroy()
    };
}
