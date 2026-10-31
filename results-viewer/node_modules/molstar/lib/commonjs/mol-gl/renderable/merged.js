"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MergedTypes = void 0;
exports.isMergeableType = isMergeableType;
exports.getMergeKey = getMergeKey;
exports.canMergeValues = canMergeValues;
exports.createMergedValues = createMergedValues;
exports.MergedRenderable = MergedRenderable;
const mol_util_1 = require("../../mol-util/index.js");
const vec2_1 = require("../../mol-math/linear-algebra/3d/vec2.js");
const vec4_1 = require("../../mol-math/linear-algebra/3d/vec4.js");
const sphere3d_1 = require("../../mol-math/geometry/primitives/sphere3d.js");
const instance_grid_1 = require("../../mol-math/geometry/instance-grid.js");
const boundary_helper_1 = require("../../mol-math/geometry/boundary-helper.js");
const interpolate_1 = require("../../mol-math/interpolate.js");
const util_1 = require("./util.js");
const schema_1 = require("./schema.js");
const spheres_1 = require("./spheres.js");
const mesh_1 = require("./mesh.js");
const cylinders_1 = require("./cylinders.js");
const lines_1 = require("./lines.js");
const points_1 = require("./points.js");
const shader_code_1 = require("../shader-code.js");
const render_item_1 = require("../webgl/render-item.js");
const renderable_1 = require("../renderable.js");
exports.MergedTypes = ['spheres', 'mesh', 'cylinders', 'lines', 'points'];
function isMergeableType(type) {
    return exports.MergedTypes.includes(type);
}
function pickGranularity(type) {
    switch (type) {
        case 'instance': return 'instance';
        case 'group': return 'group';
        case 'groupInstance': return 'groupInstance';
        case 'vertex': return 'vertex';
        default: return 'none';
    }
}
const BaseTexSpecs = [
    { tex: 'tColor', dim: 'uColorTexDim', itemSize: 3, granularity: v => pickGranularity(v.dColorType.ref.value), factor: v => { var _a; return ((_a = v.dDualColor) === null || _a === void 0 ? void 0 : _a.ref.value) ? 2 : 1; } },
    { tex: 'tSize', dim: 'uSizeTexDim', itemSize: 3, granularity: v => pickGranularity(v.dSizeType.ref.value) },
    { tex: 'tMarker', dim: 'uMarkerTexDim', itemSize: 1, granularity: v => pickGranularity(v.dMarkerType.ref.value) },
    { tex: 'tOverpaint', dim: 'uOverpaintTexDim', itemSize: 4, granularity: v => v.dOverpaint.ref.value ? pickGranularity(v.dOverpaintType.ref.value) : 'none' },
    { tex: 'tTransparency', dim: 'uTransparencyTexDim', itemSize: 1, granularity: v => v.dTransparency.ref.value ? pickGranularity(v.dTransparencyType.ref.value) : 'none' },
    { tex: 'tEmissive', dim: 'uEmissiveTexDim', itemSize: 1, granularity: v => v.dEmissive.ref.value ? pickGranularity(v.dEmissiveType.ref.value) : 'none' },
    { tex: 'tSubstance', dim: 'uSubstanceTexDim', itemSize: 4, granularity: v => v.dSubstance.ref.value ? pickGranularity(v.dSubstanceType.ref.value) : 'none' },
    { tex: 'tClipping', dim: 'uClippingTexDim', itemSize: 1, granularity: v => v.dClipping.ref.value ? pickGranularity(v.dClippingType.ref.value) : 'none' },
    { tex: 'tWiggle', dim: 'uWiggleTexDim', itemSize: 1, granularity: v => v.dWiggle.ref.value ? pickGranularity(v.dWiggleType.ref.value) : 'none' },
];
function getVertexAttributes(schema) {
    const ret = [];
    for (const k of Object.keys(schema)) {
        const spec = schema[k];
        if (spec.type === 'attribute' && spec.divisor === 0) {
            ret.push({ key: k, itemSize: spec.itemSize });
        }
    }
    return ret;
}
const MergedTypeDescriptors = {
    spheres: {
        drawMode: 'triangles',
        shaderCode: shader_code_1.SpheresShaderCode,
        schema: spheres_1.SpheresSchema,
        hasElements: false,
        // six vertices per sphere impostor share one position texel
        vertexTexels: v => v.uVertexCount.ref.value / 6,
        extraTextures: [{ tex: 'tPositionGroup', dim: 'uTexDim', itemSize: 4, float: true, granularity: () => 'vertex' }],
        vertexAttributes: getVertexAttributes(spheres_1.SpheresSchema),
    },
    mesh: {
        drawMode: 'triangles',
        shaderCode: shader_code_1.MeshShaderCode,
        schema: mesh_1.MeshSchema,
        hasElements: true,
        vertexTexels: v => v.uVertexCount.ref.value,
        extraTextures: [],
        vertexAttributes: getVertexAttributes(mesh_1.MeshSchema),
    },
    cylinders: {
        drawMode: 'triangles',
        shaderCode: shader_code_1.CylindersShaderCode,
        schema: cylinders_1.CylindersSchema,
        hasElements: true,
        vertexTexels: v => v.uVertexCount.ref.value,
        extraTextures: [],
        vertexAttributes: getVertexAttributes(cylinders_1.CylindersSchema),
    },
    lines: {
        drawMode: 'triangles',
        shaderCode: shader_code_1.LinesShaderCode,
        schema: lines_1.LinesSchema,
        hasElements: true,
        vertexTexels: v => v.uVertexCount.ref.value,
        extraTextures: [],
        vertexAttributes: getVertexAttributes(lines_1.LinesSchema),
    },
    points: {
        drawMode: 'points',
        shaderCode: shader_code_1.PointsShaderCode,
        schema: points_1.PointsSchema,
        hasElements: false,
        vertexTexels: v => v.uVertexCount.ref.value,
        extraTextures: [],
        vertexAttributes: getVertexAttributes(points_1.PointsSchema),
    },
};
//
function isDefineKey(k) {
    return k.length > 1 && k[0] === 'd' && k[1] >= 'A' && k[1] <= 'Z';
}
/**
 * Signature of everything that must be equal across members sharing a merged
 * render item: define values, granularity resolution, and lod configuration.
 *
 * Note: `lodLevels[j]`'s `scale` (index 4) is intentionally excluded - it is
 * data-dependent per member (see `Spheres.getLodLevelsValue`, based on that
 * member's own sphere count), not part of the user-configured lod preset
 * (only min/max/overlap are). Per-member scales are instead carried in the
 * `aSegmentLod` per-instance attribute (see `createMergedValues`) and
 * selected in the shader via `uLodLevel`, so they never need to match here.
 */
function getMergeKey(values) {
    var _a;
    const parts = [];
    const keys = Object.keys(values).filter(isDefineKey).sort();
    for (const k of keys) {
        parts.push(`${k}:${values[k].ref.value}`);
    }
    parts.push(`ig:${values.instanceGranularity.ref.value}`);
    parts.push(`uLod:${values.uLod.ref.value.join(',')}`);
    const lodLevels = (_a = values.lodLevels) === null || _a === void 0 ? void 0 : _a.ref.value;
    parts.push('lod:' + (lodLevels ? lodLevels.map(l => `${l[0]},${l[1]},${l[2]}`).join(';') : ''));
    return parts.join('|');
}
const SupportedVertexTypes = ['uniform', 'instance', 'group', 'groupInstance', 'vertex'];
const SupportedIgTypes = ['instance', 'groupInstance'];
function canMergeValues(type, members) {
    var _a;
    if (!isMergeableType(type))
        return false;
    if (members.length < 2)
        return false;
    const first = members[0];
    if ((_a = first.dUsePalette) === null || _a === void 0 ? void 0 : _a.ref.value)
        return false;
    if (!SupportedVertexTypes.includes(first.dColorType.ref.value))
        return false;
    if (first.dSizeType && !SupportedVertexTypes.includes(first.dSizeType.ref.value))
        return false;
    if (first.dOverpaint.ref.value && !SupportedIgTypes.includes(first.dOverpaintType.ref.value))
        return false;
    if (first.dTransparency.ref.value && !SupportedIgTypes.includes(first.dTransparencyType.ref.value))
        return false;
    if (first.dEmissive.ref.value && !SupportedIgTypes.includes(first.dEmissiveType.ref.value))
        return false;
    if (first.dSubstance.ref.value && !SupportedIgTypes.includes(first.dSubstanceType.ref.value))
        return false;
    if (first.dClipping.ref.value && !SupportedIgTypes.includes(first.dClippingType.ref.value))
        return false;
    if (first.dWiggle.ref.value && !SupportedIgTypes.includes(first.dWiggleType.ref.value))
        return false;
    const key = getMergeKey(first);
    for (let i = 1, il = members.length; i < il; ++i) {
        if (getMergeKey(members[i]) !== key)
            return false;
    }
    return true;
}
function ensureArray(array, length, ctor) {
    return array.length >= length ? array : new ctor(length);
}
const boundaryHelper = new boundary_helper_1.BoundaryHelper('98');
function createMergedValues(type, members) {
    const descriptor = MergedTypeDescriptors[type];
    const { hasElements, vertexAttributes } = descriptor;
    const first = members[0];
    const n = members.length;
    const texSpecs = [...descriptor.extraTextures, ...BaseTexSpecs].filter(spec => first[spec.tex] !== undefined);
    const segments = {
        count: n,
        instanceBases: new Array(n).fill(0),
        instanceCounts: new Array(n).fill(0),
        vertexBases: new Array(n).fill(0),
        elementOffsets: new Array(n).fill(0),
    };
    // own cells, identity must stay stable for the lifetime of the merged render item
    const own = {
        aTransform: mol_util_1.ValueCell.create(new Float32Array(0)),
        aInstance: mol_util_1.ValueCell.create(new Float32Array(0)),
        aSegment: mol_util_1.ValueCell.create(new Float32Array(0)),
        aSegmentSphere: mol_util_1.ValueCell.create(new Float32Array(0)),
        aSegmentLod: mol_util_1.ValueCell.create(new Float32Array(0)),
        drawCount: mol_util_1.ValueCell.create(0),
        instanceCount: mol_util_1.ValueCell.create(0),
        uVertexCount: mol_util_1.ValueCell.create(0),
        uInstanceCount: mol_util_1.ValueCell.create(0),
        uGroupCount: mol_util_1.ValueCell.create(0),
        boundingSphere: mol_util_1.ValueCell.create((0, sphere3d_1.Sphere3D)()),
        invariantBoundingSphere: mol_util_1.ValueCell.create((0, sphere3d_1.Sphere3D)()),
        uInvariantBoundingSphere: mol_util_1.ValueCell.create((0, vec4_1.Vec4)()),
        uMarker: mol_util_1.ValueCell.create(0),
        markerAverage: mol_util_1.ValueCell.create(0),
        markerStatus: mol_util_1.ValueCell.create(-1),
        transparencyAverage: mol_util_1.ValueCell.create(0),
        transparencyMin: mol_util_1.ValueCell.create(0),
        emissiveAverage: mol_util_1.ValueCell.create(0),
        wiggleAverage: mol_util_1.ValueCell.create(0),
        hasReflection: mol_util_1.ValueCell.create(false),
        instanceGrid: mol_util_1.ValueCell.create({ ...(0, instance_grid_1.createEmptyInstanceGrid)(), cellSize: 2 }),
        dSegmented: mol_util_1.ValueCell.create(true),
    };
    for (const { key } of vertexAttributes) {
        own[key] = mol_util_1.ValueCell.create(new Float32Array(0));
    }
    if (hasElements) {
        own.elements = mol_util_1.ValueCell.create(new Uint32Array(0));
    }
    for (const spec of texSpecs) {
        const ctor = (spec.float ? Float32Array : Uint8Array);
        own[spec.tex] = mol_util_1.ValueCell.create((0, util_1.createTextureImage)(1, spec.itemSize, ctor));
        own[spec.dim] = mol_util_1.ValueCell.create(vec2_1.Vec2.create(1, 1));
    }
    const values = {
        ...first,
        ...own,
    };
    /**
     * Extent of a member's 'group'-granularity data. `uGroupCount` comes from the
     * visual's location iterator and can understate it - e.g. particle target
     * structures iterate per particle (groupCount 1) but carry per-element sizes.
     */
    function getGroupSpan(i) {
        const v = members[i];
        let span = v.uGroupCount.ref.value;
        for (const spec of texSpecs) {
            if (spec.granularity(first) !== 'group')
                continue;
            const image = v[spec.tex].ref.value;
            const texels = image.width * image.height;
            if (texels > span)
                span = texels;
        }
        return span;
    }
    function getTexelCount(i, spec) {
        const v = members[i];
        const factor = spec.factor ? spec.factor(v) : 1;
        switch (spec.granularity(first)) {
            case 'instance': return v.instanceCount.ref.value * factor;
            case 'group': return getGroupSpan(i) * factor;
            case 'groupInstance': return v.instanceCount.ref.value * v.uGroupCount.ref.value * factor;
            case 'vertex': return descriptor.vertexTexels(v) * factor;
            case 'none': return 0;
        }
    }
    /** texel base per member for each merged texture */
    const texBases = new Map();
    for (const spec of texSpecs) {
        texBases.set(spec.tex, new Array(n).fill(0));
    }
    const memberVersions = members.map(() => ({}));
    let layoutKey = '';
    function getLayoutKey() {
        let key = '';
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            key += `${v.instanceCount.ref.value},${v.uGroupCount.ref.value},${getGroupSpan(i)},${v.uVertexCount.ref.value},${v.drawCount.ref.value};`;
        }
        return key + '#' + getMergeKey(first);
    }
    function copyTexBlock(image, spec, i, base) {
        const texels = getTexelCount(i, spec);
        const src = members[i][spec.tex].ref.value;
        image.array.set(src.array.subarray(0, texels * spec.itemSize), base * spec.itemSize);
    }
    function mergeTextureFull(spec) {
        const cell = own[spec.tex];
        const dimCell = own[spec.dim];
        const bases = texBases.get(spec.tex);
        const ctor = (spec.float ? Float32Array : Uint8Array);
        if (spec.granularity(first) === 'none') {
            // no per-segment data used, mirror the content of the first member
            const src = first[spec.tex].ref.value;
            const array = ensureArray(cell.ref.value.array, src.array.length, ctor);
            array.set(src.array);
            bases.fill(0);
            mol_util_1.ValueCell.update(cell, { array, width: src.width, height: src.height });
            mol_util_1.ValueCell.update(dimCell, vec2_1.Vec2.set(dimCell.ref.value, src.width, src.height));
            return;
        }
        let total = 0;
        for (let i = 0; i < n; ++i) {
            bases[i] = total;
            total += getTexelCount(i, spec);
        }
        const image = (0, util_1.createTextureImage)(Math.max(1, total), spec.itemSize, ctor, cell.ref.value.array);
        for (let i = 0; i < n; ++i) {
            copyTexBlock(image, spec, i, bases[i]);
        }
        mol_util_1.ValueCell.update(cell, image);
        mol_util_1.ValueCell.update(dimCell, vec2_1.Vec2.set(dimCell.ref.value, image.width, image.height));
    }
    function unionSpheres(out, key) {
        boundaryHelper.reset();
        for (let i = 0; i < n; ++i) {
            boundaryHelper.includeSphere(members[i][key].ref.value);
        }
        boundaryHelper.finishedIncludeStep();
        for (let i = 0; i < n; ++i) {
            boundaryHelper.radiusSphere(members[i][key].ref.value);
        }
        return boundaryHelper.getSphere(out);
    }
    function updateBoundingSpheres() {
        mol_util_1.ValueCell.update(own.boundingSphere, unionSpheres(own.boundingSphere.ref.value, 'boundingSphere'));
        const ibs = unionSpheres(own.invariantBoundingSphere.ref.value, 'invariantBoundingSphere');
        mol_util_1.ValueCell.update(own.invariantBoundingSphere, ibs);
        mol_util_1.ValueCell.update(own.uInvariantBoundingSphere, vec4_1.Vec4.fromSphere(own.uInvariantBoundingSphere.ref.value, ibs));
    }
    function updateMarkerAggregates() {
        let average = 0;
        let weight = 0;
        let status = members[0].markerStatus.ref.value;
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const w = Math.max(1, v.dMarkerType.ref.value === 'instance'
                ? v.instanceCount.ref.value
                : v.instanceCount.ref.value * v.uGroupCount.ref.value);
            average += v.markerAverage.ref.value * w;
            weight += w;
            if (v.markerStatus.ref.value !== status)
                status = -1;
        }
        mol_util_1.ValueCell.updateIfChanged(own.markerAverage, weight > 0 ? average / weight : 0);
        mol_util_1.ValueCell.updateIfChanged(own.markerStatus, status);
        mol_util_1.ValueCell.updateIfChanged(own.uMarker, status);
    }
    function updateAggregates() {
        let transparencyAverage = 0;
        let transparencyMin = 1;
        let emissiveAverage = 0;
        let wiggleAverage = 0;
        let hasReflection = false;
        let weight = 0;
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const w = Math.max(1, v.instanceCount.ref.value * v.uGroupCount.ref.value);
            transparencyAverage += v.transparencyAverage.ref.value * w;
            emissiveAverage += v.emissiveAverage.ref.value * w;
            wiggleAverage += v.wiggleAverage.ref.value * w;
            transparencyMin = Math.min(transparencyMin, v.transparencyMin.ref.value);
            hasReflection = hasReflection || v.hasReflection.ref.value;
            weight += w;
        }
        mol_util_1.ValueCell.updateIfChanged(own.transparencyAverage, weight > 0 ? transparencyAverage / weight : 0);
        mol_util_1.ValueCell.updateIfChanged(own.transparencyMin, transparencyMin);
        mol_util_1.ValueCell.updateIfChanged(own.emissiveAverage, weight > 0 ? emissiveAverage / weight : 0);
        mol_util_1.ValueCell.updateIfChanged(own.wiggleAverage, weight > 0 ? wiggleAverage / weight : 0);
        mol_util_1.ValueCell.updateIfChanged(own.hasReflection, hasReflection);
    }
    function copyVertexBlock(attr, i) {
        const vertexCount = members[i].uVertexCount.ref.value;
        const array = own[attr.key].ref.value;
        array.set(members[i][attr.key].ref.value.subarray(0, vertexCount * attr.itemSize), segments.vertexBases[i] * attr.itemSize);
    }
    function copyElementsBlock(i) {
        const drawCount = members[i].drawCount.ref.value;
        const vertexBase = segments.vertexBases[i];
        const elementBase = segments.elementOffsets[i] / 4;
        const src = members[i].elements.ref.value;
        const dst = own.elements.ref.value;
        for (let k = 0; k < drawCount; ++k) {
            dst[elementBase + k] = src[k] + vertexBase;
        }
    }
    /** per-segment values for the aSegment attribute */
    const segmentGroupCounts = new Array(n).fill(0);
    const segmentGroupInstanceOffsets = new Array(n).fill(0);
    const segmentGroupBases = new Array(n).fill(0);
    /** fill member i's instance block of aSegmentLod with its own (sphere-count-dependent) per-level scales */
    function copySegmentLodBlock(i, array) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        const instanceCount = segments.instanceCounts[i];
        const instanceBase = segments.instanceBases[i];
        const member = members[i];
        // gridless members are drawn at full (undecimated) detail, see the
        // `cellSize <= 1` branch in renderable.ts's cullSegment - no per-level
        // scale compensation applies then, else spheres would render too large
        const gridless = member.instanceGrid.ref.value.cellSize <= 1;
        const lodLevels = !gridless ? (_a = member.lodLevels) === null || _a === void 0 ? void 0 : _a.ref.value : undefined;
        const s0 = (_c = (_b = lodLevels === null || lodLevels === void 0 ? void 0 : lodLevels[0]) === null || _b === void 0 ? void 0 : _b[4]) !== null && _c !== void 0 ? _c : 1;
        const s1 = (_e = (_d = lodLevels === null || lodLevels === void 0 ? void 0 : lodLevels[1]) === null || _d === void 0 ? void 0 : _d[4]) !== null && _e !== void 0 ? _e : 1;
        const s2 = (_g = (_f = lodLevels === null || lodLevels === void 0 ? void 0 : lodLevels[2]) === null || _f === void 0 ? void 0 : _f[4]) !== null && _g !== void 0 ? _g : 1;
        const s3 = (_j = (_h = lodLevels === null || lodLevels === void 0 ? void 0 : lodLevels[3]) === null || _h === void 0 ? void 0 : _h[4]) !== null && _j !== void 0 ? _j : 1;
        for (let k = 0; k < instanceCount; ++k) {
            const o = (instanceBase + k) * 4;
            array[o + 0] = s0;
            array[o + 1] = s1;
            array[o + 2] = s2;
            array[o + 3] = s3;
        }
    }
    function computeSegments() {
        let instanceTotal = 0;
        let vertexTotal = 0;
        let drawTotal = 0;
        let maxGroupCount = 0;
        let groupInstanceBase = 0;
        let groupBase = 0;
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const instanceCount = v.instanceCount.ref.value;
            const groupCount = v.uGroupCount.ref.value;
            segments.instanceBases[i] = instanceTotal;
            segments.instanceCounts[i] = instanceCount;
            segments.vertexBases[i] = vertexTotal;
            segments.elementOffsets[i] = drawTotal * 4;
            segmentGroupCounts[i] = groupCount;
            segmentGroupInstanceOffsets[i] = groupInstanceBase - instanceTotal * groupCount;
            segmentGroupBases[i] = groupBase;
            instanceTotal += instanceCount;
            vertexTotal += v.uVertexCount.ref.value;
            drawTotal += v.drawCount.ref.value;
            groupInstanceBase += instanceCount * groupCount;
            groupBase += getGroupSpan(i);
            if (groupCount > maxGroupCount)
                maxGroupCount = groupCount;
        }
        segments.count = n;
        return { instanceTotal, vertexTotal, drawTotal, maxGroupCount };
    }
    function rebuildInstances(instanceTotal) {
        const segmentArray = ensureArray(own.aSegment.ref.value, instanceTotal * 3, Float32Array);
        const segmentSphereArray = ensureArray(own.aSegmentSphere.ref.value, instanceTotal * 4, Float32Array);
        const segmentLodArray = ensureArray(own.aSegmentLod.ref.value, instanceTotal * 4, Float32Array);
        // instanced attributes in per-segment blocks
        const transformArray = ensureArray(own.aTransform.ref.value, instanceTotal * 16, Float32Array);
        const instanceArray = ensureArray(own.aInstance.ref.value, instanceTotal, Float32Array);
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const instanceCount = segments.instanceCounts[i];
            const instanceBase = segments.instanceBases[i];
            transformArray.set(v.aTransform.ref.value.subarray(0, instanceCount * 16), instanceBase * 16);
            const memberInstance = v.aInstance.ref.value;
            const ibs = v.invariantBoundingSphere.ref.value;
            copySegmentLodBlock(i, segmentLodArray);
            for (let k = 0; k < instanceCount; ++k) {
                instanceArray[instanceBase + k] = memberInstance[k] + instanceBase;
                segmentArray[(instanceBase + k) * 3 + 0] = segmentGroupCounts[i];
                segmentArray[(instanceBase + k) * 3 + 1] = segmentGroupInstanceOffsets[i];
                segmentArray[(instanceBase + k) * 3 + 2] = segmentGroupBases[i];
                segmentSphereArray[(instanceBase + k) * 4 + 0] = ibs.center[0];
                segmentSphereArray[(instanceBase + k) * 4 + 1] = ibs.center[1];
                segmentSphereArray[(instanceBase + k) * 4 + 2] = ibs.center[2];
                segmentSphereArray[(instanceBase + k) * 4 + 3] = ibs.radius;
            }
        }
        mol_util_1.ValueCell.update(own.aTransform, transformArray);
        mol_util_1.ValueCell.update(own.aInstance, instanceArray);
        // cellSize > 1 keeps the renderer on the cull path, each member's OWN instanceGrid is used instead
        mol_util_1.ValueCell.update(own.instanceGrid, { ...(0, instance_grid_1.createEmptyInstanceGrid)(), cellSize: 2 });
        mol_util_1.ValueCell.update(own.aSegment, segmentArray);
        mol_util_1.ValueCell.update(own.aSegmentSphere, segmentSphereArray);
        mol_util_1.ValueCell.update(own.aSegmentLod, segmentLodArray);
    }
    function rebuild() {
        const { instanceTotal, vertexTotal, drawTotal, maxGroupCount } = computeSegments();
        rebuildInstances(instanceTotal);
        for (const attr of vertexAttributes) {
            mol_util_1.ValueCell.update(own[attr.key], ensureArray(own[attr.key].ref.value, vertexTotal * attr.itemSize, Float32Array));
            for (let i = 0; i < n; ++i)
                copyVertexBlock(attr, i);
            mol_util_1.ValueCell.update(own[attr.key], own[attr.key].ref.value);
        }
        if (hasElements) {
            mol_util_1.ValueCell.update(own.elements, ensureArray(own.elements.ref.value, drawTotal, Uint32Array));
            for (let i = 0; i < n; ++i)
                copyElementsBlock(i);
            mol_util_1.ValueCell.update(own.elements, own.elements.ref.value);
        }
        for (const spec of texSpecs) {
            mergeTextureFull(spec);
        }
        mol_util_1.ValueCell.updateIfChanged(own.drawCount, drawTotal);
        mol_util_1.ValueCell.updateIfChanged(own.instanceCount, instanceTotal);
        mol_util_1.ValueCell.updateIfChanged(own.uVertexCount, vertexTotal);
        mol_util_1.ValueCell.updateIfChanged(own.uInstanceCount, instanceTotal);
        mol_util_1.ValueCell.updateIfChanged(own.uGroupCount, maxGroupCount);
        updateBoundingSpheres();
        updateMarkerAggregates();
        updateAggregates();
    }
    function snapshotAll() {
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const mv = memberVersions[i];
            mv.aTransform = v.aTransform.ref.version;
            mv.aInstance = v.aInstance.ref.version;
            mv.boundingSphere = v.boundingSphere.ref.version;
            mv.invariantBoundingSphere = v.invariantBoundingSphere.ref.version;
            mv.markerStatus = v.markerStatus.ref.version;
            mv.markerAverage = v.markerAverage.ref.version;
            mv.transparencyAverage = v.transparencyAverage.ref.version;
            mv.transparencyMin = v.transparencyMin.ref.version;
            mv.emissiveAverage = v.emissiveAverage.ref.version;
            mv.wiggleAverage = v.wiggleAverage.ref.version;
            mv.hasReflection = v.hasReflection.ref.version;
            mv.lodLevels = v.lodLevels ? v.lodLevels.ref.version : -1;
            for (const attr of vertexAttributes) {
                mv[attr.key] = v[attr.key].ref.version;
            }
            if (hasElements) {
                mv.elements = v.elements.ref.version;
            }
            for (const spec of texSpecs) {
                mv[spec.tex] = v[spec.tex].ref.version;
            }
        }
    }
    function sync() {
        const key = getLayoutKey();
        if (key !== layoutKey) {
            layoutKey = key;
            rebuild();
            snapshotAll();
            return true;
        }
        let instancesChanged = false;
        let boundsChanged = false;
        let markersChanged = false;
        let aggregatesChanged = false;
        let elementsChanged = false;
        let lodChanged = false;
        const attributesChanged = new Set();
        for (let i = 0; i < n; ++i) {
            const v = members[i];
            const mv = memberVersions[i];
            // the shared grid placement depends on transforms and invariant spheres
            if (mv.aTransform !== v.aTransform.ref.version ||
                mv.aInstance !== v.aInstance.ref.version ||
                mv.invariantBoundingSphere !== v.invariantBoundingSphere.ref.version) {
                instancesChanged = true;
            }
            if (mv.boundingSphere !== v.boundingSphere.ref.version || mv.invariantBoundingSphere !== v.invariantBoundingSphere.ref.version) {
                boundsChanged = true;
            }
            if (mv.markerStatus !== v.markerStatus.ref.version || mv.markerAverage !== v.markerAverage.ref.version) {
                markersChanged = true;
            }
            if (mv.transparencyAverage !== v.transparencyAverage.ref.version ||
                mv.transparencyMin !== v.transparencyMin.ref.version ||
                mv.emissiveAverage !== v.emissiveAverage.ref.version ||
                mv.wiggleAverage !== v.wiggleAverage.ref.version ||
                mv.hasReflection !== v.hasReflection.ref.version) {
                aggregatesChanged = true;
            }
            for (const attr of vertexAttributes) {
                if (mv[attr.key] !== v[attr.key].ref.version) {
                    copyVertexBlock(attr, i);
                    attributesChanged.add(attr.key);
                }
            }
            if (hasElements && mv.elements !== v.elements.ref.version) {
                copyElementsBlock(i);
                elementsChanged = true;
            }
            const lodVersion = v.lodLevels ? v.lodLevels.ref.version : -1;
            if (mv.lodLevels !== lodVersion) {
                copySegmentLodBlock(i, own.aSegmentLod.ref.value);
                lodChanged = true;
            }
        }
        for (const spec of texSpecs) {
            const bases = texBases.get(spec.tex);
            let texChanged = false;
            if (spec.granularity(first) === 'none') {
                if (memberVersions[0][spec.tex] !== first[spec.tex].ref.version) {
                    mergeTextureFull(spec);
                }
                continue;
            }
            const image = own[spec.tex].ref.value;
            for (let i = 0; i < n; ++i) {
                const v = members[i];
                const changed = memberVersions[i][spec.tex] !== v[spec.tex].ref.version ||
                    // uniform-status marking updates the array without bumping the texture cell
                    (spec.tex === 'tMarker' && memberVersions[i].markerStatus !== v.markerStatus.ref.version);
                if (changed) {
                    copyTexBlock(image, spec, i, bases[i]);
                    texChanged = true;
                }
            }
            if (texChanged) {
                mol_util_1.ValueCell.update(own[spec.tex], image);
            }
        }
        if (instancesChanged)
            rebuildInstances(own.instanceCount.ref.value);
        for (const key of attributesChanged)
            mol_util_1.ValueCell.update(own[key], own[key].ref.value);
        if (elementsChanged)
            mol_util_1.ValueCell.update(own.elements, own.elements.ref.value);
        if (!instancesChanged && lodChanged)
            mol_util_1.ValueCell.update(own.aSegmentLod, own.aSegmentLod.ref.value);
        if (boundsChanged)
            updateBoundingSpheres();
        if (markersChanged)
            updateMarkerAggregates();
        if (aggregatesChanged)
            updateAggregates();
        snapshotAll();
        return false;
    }
    layoutKey = getLayoutKey();
    rebuild();
    snapshotAll();
    return { type, values, segments, sync };
}
//
function MergedRenderable(ctx, id, merged, members, state, materialId, transparency, globals) {
    const descriptor = MergedTypeDescriptors[merged.type];
    const schema = { ...schema_1.GlobalUniformSchema, ...schema_1.GlobalTextureSchema, ...schema_1.GlobalDefineSchema, ...schema_1.InternalSchema, ...descriptor.schema, ...schema_1.SegmentSchema };
    const renderValues = {
        ...merged.values,
        uObjectId: mol_util_1.ValueCell.create(id),
        dLightCount: mol_util_1.ValueCell.create(globals.dLightCount),
        dColorMarker: mol_util_1.ValueCell.create(globals.dColorMarker),
    };
    const renderItem = (0, render_item_1.createGraphicsRenderItem)(ctx, descriptor.drawMode, descriptor.shaderCode, schema, renderValues, materialId, transparency);
    const mdb = (0, renderable_1.createSegmentedMdbList)();
    const clipInfo = (0, renderable_1.createClipInfoCache)(renderValues);
    let mode = 'none';
    let lastCullFrame;
    const segment = { first: 0, offset: 0, instanceBase: 0 };
    function setSegment(i) {
        const { segments } = merged;
        segment.first = descriptor.hasElements ? 0 : segments.vertexBases[i];
        segment.offset = segments.elementOffsets[i];
        segment.instanceBase = segments.instanceBases[i];
        return segment;
    }
    function getCapacity() {
        let capacity = 0;
        for (let i = 0, il = members.length; i < il; ++i) {
            capacity += Math.max(1, members[i].instanceGrid.ref.value.cellCount) + 1;
        }
        return capacity;
    }
    function getMemberLod(i, hasLodLevels) {
        // per-member lod counts, the level ranges are equal across members
        return hasLodLevels ? members[i].lodLevels.ref.value : undefined;
    }
    function buildFullList() {
        const hasLodLevels = !!mdb.prepare(members[0].lodLevels, getCapacity(), true);
        for (let i = 0, il = members.length; i < il; ++i) {
            mdb.fullSegment(members[i], setSegment(i), getMemberLod(i, hasLodLevels));
        }
        mode = 'full';
    }
    function cull(cameraPlane, frustum, isOccluded, stats, frame) {
        // skip recomputation if this renderable was already culled for the current frame
        if (frame === lastCullFrame) {
            stats.cacheHits.cull++;
            return;
        }
        const lodLevels = mdb.prepare(members[0].lodLevels, getCapacity(), true);
        mode = 'cull';
        for (let i = 0, il = members.length; i < il; ++i) {
            mdb.cullSegment(members[i], setSegment(i), getMemberLod(i, !!lodLevels), cameraPlane, frustum, isOccluded, stats, true);
        }
        lastCullFrame = frame;
    }
    function cullSimple(d, radius, scale) {
        const lodLevels = mdb.prepare(members[0].lodLevels, getCapacity(), true);
        if (!lodLevels) {
            buildFullList();
            return;
        }
        mode = 'cull';
        for (let i = 0, il = members.length; i < il; ++i) {
            mdb.cullSimpleSegment(members[i], setSegment(i), getMemberLod(i, true), d, radius, scale);
        }
    }
    buildFullList();
    return {
        id,
        materialId,
        values: renderValues,
        state,
        cull,
        uncull: () => {
            if (mode !== 'full')
                buildFullList();
            lastCullFrame = undefined;
        },
        cullSimple,
        render: (variant, sharedTexturesCount) => {
            if (renderValues.uAlpha && renderValues.alpha) {
                mol_util_1.ValueCell.updateIfChanged(renderValues.uAlpha, (0, interpolate_1.clamp)(renderValues.alpha.ref.value * state.alphaFactor, 0, 1));
            }
            renderItem.render(variant, sharedTexturesCount, mdb.list);
        },
        getClipInfo: clipInfo.get,
        getByteCount: () => renderItem.getByteCount(),
        getProgram: (variant) => renderItem.getProgram(variant),
        setTransparency: (value) => renderItem.setTransparency(value),
        update: () => {
            merged.sync();
            mode = 'none';
            renderItem.update();
            lastCullFrame = undefined;
        },
        dispose: () => renderItem.destroy(),
    };
}
