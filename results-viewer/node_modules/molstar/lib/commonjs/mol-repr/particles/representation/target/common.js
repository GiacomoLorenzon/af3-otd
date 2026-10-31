"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleTargetRepresentationParams = exports.ParticleTargetVolumeParams = exports.ParticleTargetShapeParams = exports.ParticleTargetStructureParams = exports.ParticleTargetCommonParams = void 0;
exports.createParticleTargetPropsProvider = createParticleTargetPropsProvider;
exports.createTargetParticleTransform = createTargetParticleTransform;
exports.createTargetGeometry = createTargetGeometry;
exports.targetGeometryPropsChanged = targetGeometryPropsChanged;
exports.targetMustRecreate = targetMustRecreate;
exports.createTargetVisual = createTargetVisual;
const param_definition_1 = require("../../../../mol-util/param-definition.js");
const value_cell_1 = require("../../../../mol-util/value-cell.js");
const particle_list_1 = require("../../../../mol-model/particles/particle-list.js");
const render_object_1 = require("../../../../mol-gl/render-object.js");
const loci_1 = require("../../../../mol-model/loci.js");
const util_1 = require("../../../util.js");
const visual_1 = require("../../../visual.js");
const geometry_1 = require("../../../../mol-geo/geometry/geometry.js");
const location_iterator_1 = require("../../../../mol-geo/util/location-iterator.js");
const transform_data_1 = require("../../../../mol-geo/geometry/transform-data.js");
const color_data_1 = require("../../../../mol-geo/geometry/color-data.js");
const size_data_1 = require("../../../../mol-geo/geometry/size-data.js");
const marker_data_1 = require("../../../../mol-geo/geometry/marker-data.js");
const int_1 = require("../../../../mol-data/int.js");
const spheres_1 = require("../../../../mol-geo/geometry/spheres/spheres.js");
const mesh_1 = require("../../../../mol-geo/geometry/mesh/mesh.js");
const geometry_2 = require("../../../../mol-math/geometry.js");
const type_helpers_1 = require("../../../../mol-util/type-helpers.js");
const base_1 = require("../../../../mol-geo/geometry/base.js");
const color_1 = require("../../../../mol-theme/color.js");
const size_1 = require("../../../../mol-theme/size.js");
const uniform_1 = require("../../../../mol-theme/size/uniform.js");
const structure_1 = require("./structure.js");
const blob_surface_1 = require("./blob-surface.js");
const shape_1 = require("./shape.js");
const volume_1 = require("./volume.js");
const isosurface_1 = require("../../../volume/isosurface.js");
const blob_surface_2 = require("../../../structure/visual/util/blob-surface.js");
const util_2 = require("../../../util.js");
// ---- Params ----------------------------------------------------------------
/** Removes the params every target kind shares (see `ParticleTargetCommonParams`). */
function withoutCommon(params) {
    const out = { ...params };
    for (const k of Object.keys(exports.ParticleTargetCommonParams))
        delete out[k];
    return out;
}
/** Copies `params`, hiding each of them unless the group's `type` is `type`. */
function forType(type, params) {
    const out = {};
    for (const k of Object.keys(params)) {
        const hideIf = params[k].hideIf;
        out[k] = { ...params[k], hideIf: (p) => p.type !== type || !!(hideIf === null || hideIf === void 0 ? void 0 : hideIf(p)) };
    }
    return out;
}
// Quality is resolved per target (see `createParticleTargetPropsProvider`) and is therefore
// part of the per-kind groups, where it also drives the hiding of custom quality params.
const { quality, ...BaseParams } = base_1.BaseGeometry.Params;
/** Params shared by all target kinds; the per-kind groups below are merged on top of these. */
exports.ParticleTargetCommonParams = {
    ...BaseParams,
    instanceGranularity: param_definition_1.ParamDefinition.Boolean(true, { isHidden: true }), // groupCount is always 1, so granularity is moot
    lodLevels: param_definition_1.ParamDefinition.ObjectList({
        minDistance: param_definition_1.ParamDefinition.Numeric(0),
        maxDistance: param_definition_1.ParamDefinition.Numeric(0),
        overlap: param_definition_1.ParamDefinition.Numeric(0),
        stride: param_definition_1.ParamDefinition.Numeric(0),
        scaleBias: param_definition_1.ParamDefinition.Numeric(3, { min: 0.1, max: 10, step: 0.1 }),
    }, o => `${o.stride}`, {
        ...base_1.BaseGeometry.CullingLodCategory,
        defaultValue: spheres_1.Spheres.LodLevelsPresets['quality'],
        presets: Object.entries(spheres_1.Spheres.LodLevelsPresets).map(([k, v]) => [v, k])
    })
};
/** Params for targets that are structures, rendered as sphere impostors, a sphere mesh or a blob surface. */
exports.ParticleTargetStructureParams = {
    ...withoutCommon(spheres_1.Spheres.Params),
    ...withoutCommon(mesh_1.Mesh.Params),
    solidInterior: param_definition_1.ParamDefinition.Boolean(true, base_1.BaseGeometry.ShadingCategory),
    type: param_definition_1.ParamDefinition.Select('spacefill', param_definition_1.ParamDefinition.arrayToOptions(['spacefill', 'blob-surface']), { isEssential: true, description: 'How the elements of the target are rendered.' }),
    ...forType('spacefill', {
        sizeFactor: param_definition_1.ParamDefinition.Numeric(1, { min: 0.01, max: 10, step: 0.01 }),
        detail: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 3, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
        tryUseImpostor: param_definition_1.ParamDefinition.Boolean(true),
    }),
    ...forType('blob-surface', {
        blobSize: blob_surface_2.BlobSurfaceCoreParams.blobSize,
        blobMethod: blob_surface_2.BlobSurfaceCoreParams.blobMethod,
        resolution: blob_surface_2.BlobSurfaceCoreParams.resolution,
        adjustResolution: blob_surface_2.BlobSurfaceCoreParams.adjustResolution,
        blobShape: blob_surface_2.BlobSurfaceCoreParams.blobShape,
        radiusOffset: blob_surface_2.BlobSurfaceCoreParams.radiusOffset,
        smoothness: blob_surface_2.BlobSurfaceCoreParams.smoothness,
    }),
};
/** Params for targets that are shapes, rendered using the shape's own geometry. */
exports.ParticleTargetShapeParams = {
    scaleByRadius: param_definition_1.ParamDefinition.Boolean(true, { description: 'Scale each instance of the shape by the radius of the particle it is placed at.' }),
    ...withoutCommon(mesh_1.Mesh.Params),
};
/** Params for targets that are volumes, rendered as an isosurface mesh or as dots. */
exports.ParticleTargetVolumeParams = {
    ...withoutCommon(spheres_1.Spheres.Params),
    ...withoutCommon(mesh_1.Mesh.Params),
    solidInterior: param_definition_1.ParamDefinition.Boolean(true, base_1.BaseGeometry.ShadingCategory),
    type: param_definition_1.ParamDefinition.Select('isosurface', param_definition_1.ParamDefinition.arrayToOptions(['isosurface', 'dot']), { isEssential: true, description: 'How the volume of the target is rendered.' }),
    isoValue: isosurface_1.VolumeIsosurfaceParams.isoValue,
    ...forType('isosurface', {
        wrap: isosurface_1.VolumeIsosurfaceParams.wrap,
        floodfill: isosurface_1.VolumeIsosurfaceParams.floodfill,
    }),
    ...forType('dot', {
        perturbPositions: param_definition_1.ParamDefinition.Boolean(false),
        sizeFactor: param_definition_1.ParamDefinition.Numeric(1, { min: 0, max: 10, step: 0.1 }, { description: 'Radius of a dot. Dots are sized uniformly, the representation size theme does not apply to them.' }),
        detail: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 3, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
        tryUseImpostor: param_definition_1.ParamDefinition.Boolean(true),
    }),
    scaleByRadius: param_definition_1.ParamDefinition.Boolean(false, { description: 'Scale each instance of the volume geometry by the radius of the particle it is placed at.' }),
};
exports.ParticleTargetRepresentationParams = {
    ...exports.ParticleTargetCommonParams,
    structure: param_definition_1.ParamDefinition.Group(exports.ParticleTargetStructureParams, { isExpanded: false, description: 'Parameters applied to targets that are structures.' }),
    shape: param_definition_1.ParamDefinition.Group(exports.ParticleTargetShapeParams, { isExpanded: false, description: 'Parameters applied to targets that are shapes.' }),
    volume: param_definition_1.ParamDefinition.Group(exports.ParticleTargetVolumeParams, { isExpanded: false, description: 'Parameters applied to targets that are volumes.' }),
};
/**
 * Create a provider that flattens the representation props for a single target: common props
 * with the group for the target's kind merged on top, with quality-derived props resolved
 * against the target's own data (e.g. sphere detail from the number of spheres).
 *
 * The per-kind flattening is done once up front and the quality resolution is memoized per
 * target data object, since targets are commonly shared between many particles and the work
 * would otherwise be repeated for every target on every update.
 *
 * Create one provider per update; it holds the props by value.
 */
function createParticleTargetPropsProvider(props) {
    const { structure, shape, volume, ...common } = props;
    const bases = {
        structure: { ...common, ...structure },
        shape: { ...common, ...shape },
        volume: { ...common, ...volume },
    };
    const cache = new Map();
    return target => {
        const data = particle_list_1.ParticleTarget.data(target);
        let resolved = cache.get(data);
        if (!resolved) {
            const flat = bases[target.kind];
            resolved = { ...flat, ...(0, util_2.getQualityProps)(flat, data) };
            cache.set(data, resolved);
        }
        return resolved;
    };
}
// ---- Transform helpers -----------------------------------------------------
/**
 * Build per-instance transforms placing the target geometry at each of `indices`.
 *
 * The geometry is built at its actual coordinates, centered at `invariantBoundingSphere.center`
 * rather than at the origin. Each particle transform is therefore composed with a pre-translation
 * by `-center` so that the geometry renders centred on the particle position. When `scaleByRadius`
 * is set (e.g. for shape targets), each instance is additionally scaled by the particle radius;
 * the scaling is applied before the center subtraction so the basis already accounts for it.
 * The bounding sphere used for grid/culling purposes is likewise inflated by the largest radius
 * in play, since it is otherwise unaware of the per-instance scale (see `calcInstanceGrid`).
 */
function createTargetParticleTransform(particles, indices, invariantBoundingSphere, cellSize, batchSize, scaleByRadius, transformData) {
    // Shared across every target visual, so it must not be mutated here.
    const src = (0, particle_list_1.getParticleTransforms)(particles);
    const instanceCount = int_1.OrderedSet.size(indices);
    // reuse the previous output array when updating in place; createTransform copies it into its cells
    const prev = transformData === null || transformData === void 0 ? void 0 : transformData.transform.ref.value;
    const transformArray = prev && prev.length >= instanceCount * 16 ? prev : new Float32Array(instanceCount * 16);
    // resolve the OrderedSet union once instead of per-element getAt dispatch in the hot loop
    let sortedIndices;
    let startIdx = 0;
    if (int_1.Interval.is(indices))
        startIdx = int_1.Interval.start(indices);
    else
        sortedIndices = indices;
    const radiiArr = scaleByRadius ? particles.radii : undefined;
    const { center } = invariantBoundingSphere;
    const cx = center[0], cy = center[1], cz = center[2];
    const hasCenter = cx !== 0 || cy !== 0 || cz !== 0;
    let maxRadius = 1;
    if (!radiiArr && !sortedIndices) {
        // contiguous unscaled instances: copy the block wholesale, then fix up the translations
        transformArray.set(src.subarray(startIdx * 16, (startIdx + instanceCount) * 16));
        if (hasCenter) {
            for (let i = 0; i < instanceCount; i++) {
                const o = i * 16;
                transformArray[o + 12] -= transformArray[o + 0] * cx + transformArray[o + 4] * cy + transformArray[o + 8] * cz;
                transformArray[o + 13] -= transformArray[o + 1] * cx + transformArray[o + 5] * cy + transformArray[o + 9] * cz;
                transformArray[o + 14] -= transformArray[o + 2] * cx + transformArray[o + 6] * cy + transformArray[o + 10] * cz;
            }
        }
    }
    else {
        for (let i = 0; i < instanceCount; i++) {
            const pi = sortedIndices ? sortedIndices[i] : startIdx + i;
            const so = pi * 16;
            const o = i * 16;
            let s = 1;
            if (radiiArr) {
                const r = radiiArr[pi];
                if (r > 0)
                    s = r;
                if (s > maxRadius)
                    maxRadius = s;
            }
            for (let j = 0; j < 12; j++)
                transformArray[o + j] = src[so + j] * s;
            transformArray[o + 15] = src[so + 15];
            if (hasCenter) {
                transformArray[o + 12] = src[so + 12] - (transformArray[o + 0] * cx + transformArray[o + 4] * cy + transformArray[o + 8] * cz);
                transformArray[o + 13] = src[so + 13] - (transformArray[o + 1] * cx + transformArray[o + 5] * cy + transformArray[o + 9] * cz);
                transformArray[o + 14] = src[so + 14] - (transformArray[o + 2] * cx + transformArray[o + 6] * cy + transformArray[o + 10] * cz);
            }
            else {
                transformArray[o + 12] = src[so + 12];
                transformArray[o + 13] = src[so + 13];
                transformArray[o + 14] = src[so + 14];
            }
        }
    }
    // `calcInstanceGrid` (used inside `createTransform`) builds its grid/culling bounds from
    // `invariantBoundingSphere.radius` alone and does not account for any scale baked into the
    // per-instance transform matrices. Since scaling-by-radius applies such a scale above, the
    // sphere passed on for grid/culling purposes must be inflated by the largest radius used,
    // otherwise larger particles get under-sized cells/LOD bounds and can be culled incorrectly.
    const gridBoundingSphere = scaleByRadius && maxRadius !== 1
        ? geometry_2.Sphere3D.create(center, invariantBoundingSphere.radius * maxRadius)
        : invariantBoundingSphere;
    return (0, transform_data_1.createTransform)(transformArray, instanceCount, gridBoundingSphere, cellSize, batchSize, transformData);
}
// ---- Per-target geometry dispatch ------------------------------------------
/** The reference data backing a target, used for change detection. */
function targetData(target) {
    return particle_list_1.ParticleTarget.data(target);
}
/** Whether the target geometry is scaled by the per-particle radius. */
function targetScaleByRadius(target, props) {
    return target.kind === 'structure' ? false : !!props.scaleByRadius;
}
/** Whether a volume target is rendered as dots rather than as an isosurface. */
function isVolumeDot(target, props) {
    return target.kind === 'volume' && props.type === 'dot';
}
let _dotSizeTheme;
function getDotSizeTheme() {
    if (!_dotSizeTheme)
        _dotSizeTheme = (0, uniform_1.UniformSizeTheme)({}, { value: 1 });
    return _dotSizeTheme;
}
function createTargetGeometry(ctx, target, theme, props, webgl, existing) {
    const spheresOrMesh = (existing === null || existing === void 0 ? void 0 : existing.kind) === 'spheres' || (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined;
    switch (target.kind) {
        case 'structure': return props.type === 'blob-surface'
            ? (0, blob_surface_1.createBlobSurfaceTargetGeometry)(ctx, target.structure, theme, props, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined)
            : (0, structure_1.createStructureTargetGeometry)(ctx, target.structure, theme, props, webgl, spheresOrMesh);
        case 'shape': return (0, shape_1.createShapeTargetGeometry)(target.shape, existing);
        case 'volume': return (0, volume_1.createVolumeTargetGeometry)(ctx, target.volume, theme, props, webgl, spheresOrMesh);
    }
}
function targetGeometryPropsChanged(target, oldProps, newProps, webgl) {
    switch (target.kind) {
        case 'structure': return newProps.type === 'blob-surface'
            ? (0, blob_surface_1.blobSurfaceTargetGeometryPropsChanged)(oldProps, newProps)
            : (0, structure_1.structureTargetGeometryPropsChanged)(oldProps, newProps, webgl);
        case 'shape': return false;
        case 'volume': return (0, volume_1.volumeTargetGeometryPropsChanged)(target.volume, oldProps, newProps, webgl);
    }
}
function targetMustRecreate(target, oldProps, newProps) {
    switch (target.kind) {
        case 'structure': return (0, structure_1.structureTargetMustRecreate)(oldProps, newProps);
        case 'shape': return false;
        case 'volume': return (0, volume_1.volumeTargetMustRecreate)(oldProps, newProps);
    }
}
function targetSizeFactorChanged(target, oldProps, newProps, webgl) {
    switch (target.kind) {
        case 'structure': return (0, structure_1.structureTargetSizeFactorChanged)(oldProps, newProps, webgl);
        case 'shape': return false;
        case 'volume': return (0, volume_1.volumeTargetSizeFactorChanged)(oldProps, newProps, webgl);
    }
}
/** Whether a size theme change requires rebuilding the geometry (sphere meshes bake in their radii). */
function targetSizeThemeAffectsGeometry(target, props, webgl) {
    return target.kind === 'structure' && !(0, structure_1.structureTargetUseImpostor)(props, webgl);
}
function createTargetVisual(_targetId, materialId, webgl) {
    const updateState = util_1.VisualUpdateState.create();
    let renderObject;
    let geometry;
    let geometryVersion = -1;
    let locationIt;
    let positionIt;
    let currentTargetData;
    let currentTargetKind;
    let currentProps;
    let currentTheme;
    let currentParticles;
    let currentParticleIndices;
    /** Location iterator: groupCount = 1 (particle-granularity), instanceCount = particle count for this target.
     *  Uses the original (unfiltered) `ParticleList` so that themes receive the correct particle index. */
    function createLocIt(particles, indices) {
        const loc = particle_list_1.Particle.Location(particles, 0);
        return (0, location_iterator_1.LocationIterator)(1, int_1.OrderedSet.size(indices), 1, (_groupIndex, instanceIndex) => {
            loc.index = int_1.OrderedSet.getAt(indices, instanceIndex);
            return loc;
        }, false);
    }
    /** Create a renderObject from scratch for a geometry + the target's particles. */
    function createRO(geom, particles, particleIndices, theme, props, target, scaleByRadius) {
        const { createValues, createRenderableState } = geometry_1.Geometry.getUtils(geom);
        const instanceCount = int_1.OrderedSet.size(particleIndices);
        const transform = instanceCount > 0
            ? createTargetParticleTransform(particles, particleIndices, geom.boundingSphere, props.cellSize, props.batchSize, scaleByRadius)
            : (0, transform_data_1.createIdentityTransform)();
        locationIt = createLocIt(particles, particleIndices);
        const values = createValues(geom, transform, locationIt, theme, props);
        const state = createRenderableState(props);
        positionIt = geometry_1.Geometry.getUtils(geom).createPositionIterator(geom, values);
        // Sizes of a structure target are per-element, unlike the per-particle colors and picking.
        if (target.kind === 'structure' && 'uSize' in values) {
            (0, structure_1.createStructureTargetSizes)(target.structure, theme, values);
        }
        return (0, render_object_1.createRenderObject)(geom.kind, values, state, materialId);
    }
    async function createOrUpdate(ctx, representationTheme, inputProps, particles, particleIndices, target) {
        util_1.VisualUpdateState.reset(updateState);
        // Marking is per particle, and this visual's location iterator is per particle too
        // (groupCount 1). A structure target's geometry groups are its elements though, so
        // `groupInstance` granularity would index marker data by particle id + element id.
        const props = { ...inputProps, instanceGranularity: true };
        // Dots are sized uniformly and scaled by `sizeFactor`; the representation's per-particle
        // size theme would make every dot as large as the particle it belongs to.
        const theme = isVolumeDot(target, props)
            ? { color: representationTheme.color, size: getDotSizeTheme() }
            : representationTheme;
        const data = targetData(target);
        const targetKindChanged = currentTargetKind !== undefined && target.kind !== currentTargetKind;
        const targetChanged = data !== currentTargetData;
        // `particleIndices` is usually an `Interval`, which is packed into a plain number, so two
        // particle lists with the same target layout (e.g. two frames of a trajectory) compare `===`.
        // The instance data therefore has to be keyed on the `ParticleList` itself as well.
        const indicesChanged = particleIndices !== currentParticleIndices;
        const particlesChanged = indicesChanged || particles !== currentParticles;
        const scaleByRadius = targetScaleByRadius(target, props);
        const geometryPropsChanged = currentProps && !targetKindChanged ? targetGeometryPropsChanged(target, currentProps, props, webgl) : false;
        const colorThemeChanged = !currentTheme || !color_1.ColorTheme.areEqual(theme.color, currentTheme.color);
        const sizeThemeChanged = !currentTheme || !size_1.SizeTheme.areEqual(theme.size, currentTheme.size);
        const sizeFactorChanged = !!currentProps && !targetKindChanged && targetSizeFactorChanged(target, currentProps, props, webgl);
        if (!renderObject || targetKindChanged || targetChanged || (currentProps && targetMustRecreate(target, currentProps, props))) {
            updateState.createNew = true;
        }
        else {
            updateState.createGeometry = targetChanged || geometryPropsChanged || (sizeThemeChanged && targetSizeThemeAffectsGeometry(target, props, webgl));
            updateState.updateMatrix = particlesChanged || targetChanged || targetScaleByRadius(target, currentProps) !== scaleByRadius;
            // colors/sizes are keyed by instance (via `locationIt`/`positionIt`, built from `particleIndices`),
            // so a changed particle set requires rebuilding them even if the theme itself is unchanged.
            updateState.updateColor = colorThemeChanged || particlesChanged || updateState.createGeometry;
            updateState.updateSize = sizeThemeChanged || sizeFactorChanged || updateState.createGeometry ||
                (particlesChanged && target.kind !== 'structure');
        }
        if (updateState.createNew) {
            updateState.createGeometry = true;
            updateState.updateColor = true;
            updateState.updateSize = true;
            updateState.updateMatrix = true;
        }
        let newGeom;
        if (updateState.createGeometry) {
            const built = createTargetGeometry(ctx, target, theme, props, webgl, geometry);
            newGeom = (0, type_helpers_1.isPromiseLike)(built) ? await built : built;
        }
        if (updateState.createNew || newGeom) {
            const g = (newGeom !== null && newGeom !== void 0 ? newGeom : geometry);
            geometry = g;
            geometryVersion++;
            renderObject = createRO(g, particles, particleIndices, theme, props, target, scaleByRadius);
        }
        else if (renderObject) {
            if (indicesChanged) {
                // Markers are per-instance; a new particle set changes the instance count and the
                // meaning of each index. Stale markers make `getMarkersAverage` read out of bounds
                // (NaN `markerAverage`), which silently drops the visual from the marking pass.
                const instanceCount = int_1.OrderedSet.size(particleIndices);
                const type = renderObject.values.dMarkerType.ref.value;
                (0, marker_data_1.createMarkers)(instanceCount, type, renderObject.values);
            }
            if (updateState.updateMatrix && int_1.OrderedSet.size(particleIndices) > 0) {
                createTargetParticleTransform(particles, particleIndices, geometry.boundingSphere, props.cellSize, props.batchSize, scaleByRadius, renderObject.values);
                const geomUtils = geometry_1.Geometry.getUtils(geometry);
                // TODO: needs update? how to do efficeintly? geomUtils is too slow
                // geomUtils.updateBoundingSphere(renderObject.values as any, geometry!);
                positionIt = geomUtils.createPositionIterator(geometry, renderObject.values);
                if ('lodLevels' in renderObject.values) {
                    // instanceGrid (and its cellCount) was just rebuilt above; bump the `lodLevels`
                    // version to force `renderable.cull` to resize/refresh its per-level multidraw
                    // data (`mdbDataList`) instead of reusing stale, potentially undersized arrays -
                    // otherwise cells beyond the old cellCount are silently dropped from culling,
                    // which can leave the wrong (smaller) LOD level's spheres rendered.
                    value_cell_1.ValueCell.update(renderObject.values.lodLevels, renderObject.values.lodLevels.ref.value);
                }
            }
            if (updateState.updateColor) {
                locationIt = createLocIt(particles, particleIndices);
                (0, color_data_1.createColors)(locationIt, positionIt, theme.color, renderObject.values);
            }
            if (updateState.updateSize && 'uSize' in renderObject.values) {
                if (target.kind === 'structure') {
                    (0, structure_1.createStructureTargetSizes)(target.structure, theme, renderObject.values);
                }
                else {
                    locationIt = createLocIt(particles, particleIndices);
                    (0, size_data_1.createSizes)(locationIt, positionIt, theme.size, renderObject.values);
                }
            }
            const geomUtils = geometry_1.Geometry.getUtils(geometry);
            geomUtils.updateValues(renderObject.values, props);
            geomUtils.updateRenderableState(renderObject.state, props);
        }
        currentTargetData = data;
        currentTargetKind = target.kind;
        currentProps = { ...props };
        currentTheme = theme;
        currentParticles = particles;
        currentParticleIndices = particleIndices;
    }
    function mark(loci, action) {
        if (!renderObject || !currentParticleIndices)
            return false;
        const instanceCount = int_1.OrderedSet.size(currentParticleIndices);
        const particleIndices = currentParticleIndices;
        function lociApply(loci, apply, _isMarking) {
            // Fast path: whole visual selected
            if ((0, loci_1.isEveryLoci)(loci)) {
                return apply(int_1.Interval.ofBounds(0, instanceCount));
            }
            if (!particle_list_1.Particle.isLoci(loci) || particle_list_1.Particle.isLociEmpty(loci))
                return false;
            // Intersect loci indices with this visual's particle indices
            const intersection = int_1.OrderedSet.intersect(loci.indices, particleIndices);
            const intersectionSize = int_1.OrderedSet.size(intersection);
            if (intersectionSize === 0)
                return false;
            // Fast path: all instances in this target are covered
            if (intersectionSize === instanceCount) {
                return apply(int_1.Interval.ofBounds(0, instanceCount));
            }
            // Iterate intersection in order; indexOf gives monotonically increasing instance indices → merge runs
            let changed = false;
            let start = -1, end = -1;
            int_1.OrderedSet.forEach(intersection, particleIdx => {
                const instanceIdx = int_1.OrderedSet.indexOf(particleIndices, particleIdx);
                if (start === -1) {
                    start = end = instanceIdx;
                }
                else if (instanceIdx === end + 1) {
                    end = instanceIdx;
                }
                else {
                    if (apply(int_1.Interval.ofBounds(start, end + 1)))
                        changed = true;
                    start = end = instanceIdx;
                }
            });
            if (start !== -1 && apply(int_1.Interval.ofBounds(start, end + 1)))
                changed = true;
            return changed;
        }
        return visual_1.Visual.mark(renderObject, loci, action, lociApply);
    }
    function destroy() {
        renderObject = undefined;
        geometry = undefined;
        currentTargetData = undefined;
        currentTargetKind = undefined;
        currentProps = undefined;
        currentTheme = undefined;
        currentParticles = undefined;
        currentParticleIndices = undefined;
    }
    return {
        get renderObject() { return renderObject; },
        get geometryVersion() { return geometryVersion; },
        get particleIndices() { return currentParticleIndices; },
        createOrUpdate,
        mark,
        destroy,
    };
}
