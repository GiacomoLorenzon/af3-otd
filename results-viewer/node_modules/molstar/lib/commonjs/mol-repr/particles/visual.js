"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleParams = void 0;
exports.createParticleTransform = createParticleTransform;
exports.ParticleVisual = ParticleVisual;
const visual_1 = require("../visual.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const geometry_1 = require("../../mol-geo/geometry/geometry.js");
const theme_1 = require("../../mol-theme/theme.js");
const transform_data_1 = require("../../mol-geo/geometry/transform-data.js");
const render_object_1 = require("../../mol-gl/render-object.js");
const picking_1 = require("../../mol-geo/geometry/picking.js");
const loci_1 = require("../../mol-model/loci.js");
const int_1 = require("../../mol-data/int.js");
const util_1 = require("../util.js");
const color_1 = require("../../mol-theme/color.js");
const mol_util_1 = require("../../mol-util/index.js");
const size_data_1 = require("../../mol-geo/geometry/size-data.js");
const color_data_1 = require("../../mol-geo/geometry/color-data.js");
const type_helpers_1 = require("../../mol-util/type-helpers.js");
const marker_data_1 = require("../../mol-geo/geometry/marker-data.js");
const size_1 = require("../../mol-theme/size.js");
const base_1 = require("../../mol-geo/geometry/base.js");
exports.ParticleParams = {
    ...base_1.BaseGeometry.Params,
};
function createParticleTransform(particles, invariantBoundingSphere, cellSize, batchSize, transformData) {
    const transformArray = (0, particle_list_1.getParticleTransforms)(particles);
    return (0, transform_data_1.createTransform)(transformArray, particles.count, invariantBoundingSphere, cellSize, batchSize, transformData);
}
function createParticleRenderObject(particles, geometry, locationIt, theme, props, materialId) {
    const { createValues, createRenderableState } = geometry_1.Geometry.getUtils(geometry);
    const transform = locationIt.nonInstanceable
        ? (0, transform_data_1.createIdentityTransform)()
        : createParticleTransform(particles, geometry.boundingSphere, props.cellSize, props.batchSize);
    const values = createValues(geometry, transform, locationIt, theme, props);
    const state = createRenderableState(props);
    mol_util_1.ValueCell.update(values.boundingSphere, particle_list_1.Particle.getBoundary(particles).sphere);
    return (0, render_object_1.createRenderObject)(geometry.kind, values, state, materialId);
}
function eachParticleLoci(loci, particles, apply) {
    if (!particle_list_1.Particle.isLoci(loci))
        return false;
    if (particle_list_1.Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    let changed = false;
    int_1.OrderedSet.forEach(loci.indices, idx => {
        if (apply(int_1.Interval.ofSingleton(idx)))
            changed = true;
    });
    return changed;
}
function ParticleVisual(builder, materialId) {
    const { defaultProps, createGeometry, createLocationIterator, getLoci, eachLocation, setUpdateState, overrideTheme, mustRecreate, dispose } = builder;
    const { updateValues, updateBoundingSphere, updateRenderableState, createPositionIterator } = builder.geometryUtils;
    const updateState = util_1.VisualUpdateState.create();
    let renderObject;
    let newProps;
    let newTheme;
    let newParticles;
    let currentProps = Object.assign({}, defaultProps);
    let currentTheme = theme_1.Theme.createEmpty();
    let currentParticles;
    let geometry;
    let geometryVersion = -1;
    let locationIt;
    let positionIt;
    function prepareUpdate(theme, props, particles) {
        if (!particles && !currentParticles) {
            throw new Error('missing particles');
        }
        newProps = Object.assign({}, currentProps, props);
        newTheme = theme;
        newParticles = particles;
        util_1.VisualUpdateState.reset(updateState);
        if (!renderObject) {
            updateState.createNew = true;
            updateState.createGeometry = true;
            return;
        }
        setUpdateState(updateState, newParticles, currentParticles, newProps, currentProps, newTheme, currentTheme);
        if (newParticles !== currentParticles) {
            // A new `ParticleList` does not necessarily mean the geometry must be
            // rebuilt from scratch (e.g. a new trajectory frame with the same topology
            // but different coordinates). Refresh transform/color/size unconditionally,
            // but leave the decision of whether the geometry itself needs to be
            // recreated (e.g. because it bakes per-particle positions, like fiber
            // curves) to `setUpdateState` above - mirroring how `ComplexVisual` only
            // recreates geometry when the structure is not equivalent or its
            // hierarchy changed, instead of on every new `Structure` reference.
            updateState.updateTransform = true;
            updateState.updateColor = true;
            updateState.updateSize = true;
        }
        if (!color_1.ColorTheme.areEqual(newTheme.color, currentTheme.color)) {
            updateState.updateColor = true;
        }
        if (!size_1.SizeTheme.areEqual(newTheme.size, currentTheme.size)) {
            updateState.updateSize = true;
        }
        if (locationIt.nonInstanceable) {
            if (newProps.instanceGranularity !== currentProps.instanceGranularity) {
                updateState.updateTransform = true;
            }
        }
        else {
            if (newProps.instanceGranularity !== currentProps.instanceGranularity || newProps.cellSize !== currentProps.cellSize || newProps.batchSize !== currentProps.batchSize) {
                updateState.updateTransform = true;
            }
            if (updateState.updateTransform) {
                updateState.updateMatrix = true;
            }
        }
        if (updateState.updateSize && !('uSize' in renderObject.values)) {
            updateState.createGeometry = true;
        }
        if (updateState.createGeometry) {
            updateState.updateColor = true;
            updateState.updateSize = true;
        }
    }
    function update(newGeometry) {
        const effectiveTheme = overrideTheme ? overrideTheme(newTheme, newProps) : newTheme;
        if (updateState.createNew) {
            if (newGeometry) {
                locationIt = createLocationIterator(newParticles, newGeometry);
                renderObject = createParticleRenderObject(newParticles, newGeometry, locationIt, effectiveTheme, newProps, materialId);
                positionIt = createPositionIterator(newGeometry, renderObject.values);
            }
            else {
                throw new Error('expected geometry to be given');
            }
        }
        else {
            if (!renderObject) {
                throw new Error('expected renderObject to be available');
            }
            if (updateState.updateColor || updateState.updateSize || updateState.updateTransform || updateState.updateLocation) {
                locationIt = createLocationIterator(newParticles, newGeometry || geometry);
            }
            if (updateState.updateTransform || updateState.updateLocation) {
                const { instanceCount, groupCount } = locationIt;
                if ((0, base_1.resolveInstanceGranularity)(newProps.instanceGranularity, groupCount, instanceCount)) {
                    (0, marker_data_1.createMarkers)(instanceCount, 'instance', renderObject.values);
                }
                else {
                    (0, marker_data_1.createMarkers)(instanceCount * groupCount, 'groupInstance', renderObject.values);
                }
            }
            if (updateState.updateMatrix) {
                createParticleTransform(newParticles, (newGeometry || geometry).boundingSphere, newProps.cellSize, newProps.batchSize, renderObject.values);
            }
            if (updateState.createGeometry) {
                if (newGeometry) {
                    mol_util_1.ValueCell.updateIfChanged(renderObject.values.drawCount, geometry_1.Geometry.getDrawCount(newGeometry));
                    mol_util_1.ValueCell.updateIfChanged(renderObject.values.uVertexCount, geometry_1.Geometry.getVertexCount(newGeometry));
                    mol_util_1.ValueCell.updateIfChanged(renderObject.values.uGroupCount, locationIt.groupCount);
                }
                else {
                    throw new Error('expected geometry to be given');
                }
            }
            if (updateState.updateTransform || updateState.createGeometry) {
                updateBoundingSphere(renderObject.values, newGeometry || geometry);
                positionIt = createPositionIterator(newGeometry || geometry, renderObject.values);
            }
            if (updateState.updateSize) {
                // not all geometries have size data, so check here
                if ('uSize' in renderObject.values) {
                    (0, size_data_1.createSizes)(locationIt, positionIt, effectiveTheme.size, renderObject.values);
                }
            }
            if (updateState.updateColor) {
                (0, color_data_1.createColors)(locationIt, positionIt, effectiveTheme.color, renderObject.values);
            }
            updateValues(renderObject.values, newProps);
            updateRenderableState(renderObject.state, newProps);
        }
        currentProps = newProps;
        currentTheme = newTheme;
        currentParticles = newParticles;
        if (newGeometry) {
            geometry = newGeometry;
            geometryVersion += 1;
        }
    }
    function lociApply(loci, apply) {
        const instanceGranularity = (0, base_1.resolveInstanceGranularity)(currentProps.instanceGranularity, locationIt.groupCount, locationIt.instanceCount);
        if ((0, loci_1.isEveryLoci)(loci)) {
            if (instanceGranularity) {
                return apply(int_1.Interval.ofBounds(0, locationIt.instanceCount));
            }
            else {
                return apply(int_1.Interval.ofBounds(0, locationIt.groupCount * locationIt.instanceCount));
            }
        }
        else {
            if (instanceGranularity) {
                return eachParticleLoci(loci, currentParticles, apply);
            }
            else {
                return eachLocation(loci, currentParticles, currentProps, apply, geometry);
            }
        }
    }
    return {
        get groupCount() { return locationIt ? locationIt.count : 0; },
        get renderObject() { return renderObject; },
        get geometryVersion() { return geometryVersion; },
        async createOrUpdate(ctx, theme, props = {}, particleKey) {
            prepareUpdate(theme, props, (particleKey === null || particleKey === void 0 ? void 0 : particleKey.particles) || currentParticles);
            if (updateState.createGeometry) {
                const newGeometry = createGeometry(ctx, newParticles, newTheme, newProps, geometry);
                return (0, type_helpers_1.isPromiseLike)(newGeometry) ? newGeometry.then(update) : update(newGeometry);
            }
            else {
                update();
            }
        },
        getLoci(pickingId) {
            if (!renderObject)
                return loci_1.EmptyLoci;
            if ((0, base_1.resolveInstanceGranularity)(currentProps.instanceGranularity, locationIt.groupCount, locationIt.instanceCount)) {
                pickingId = { ...pickingId, groupId: picking_1.PickingId.Null };
            }
            return getLoci(pickingId, currentParticles, currentProps, renderObject.id, geometry);
        },
        eachLocation(cb) {
            locationIt.reset();
            while (locationIt.hasNext) {
                const { location, isSecondary } = locationIt.move();
                cb(location, isSecondary);
            }
        },
        mark(loci, action) {
            return visual_1.Visual.mark(renderObject, loci, action, lociApply);
        },
        setVisibility(visible) {
            visual_1.Visual.setVisibility(renderObject, visible);
        },
        setAlphaFactor(alphaFactor) {
            visual_1.Visual.setAlphaFactor(renderObject, alphaFactor);
        },
        setPickable(pickable) {
            visual_1.Visual.setPickable(renderObject, pickable);
        },
        setColorOnly(colorOnly) {
            visual_1.Visual.setColorOnly(renderObject, colorOnly);
        },
        setTransform(matrix, instanceMatrices) {
            visual_1.Visual.setTransform(renderObject, matrix, instanceMatrices);
        },
        setOverpaint(overpaint) {
            return visual_1.Visual.setOverpaint(renderObject, overpaint, lociApply, true);
        },
        setTransparency(transparency) {
            return visual_1.Visual.setTransparency(renderObject, transparency, lociApply, true);
        },
        setEmissive(emissive) {
            return visual_1.Visual.setEmissive(renderObject, emissive, lociApply, true);
        },
        setSubstance(substance) {
            return visual_1.Visual.setSubstance(renderObject, substance, lociApply, true);
        },
        setClipping(clipping) {
            return visual_1.Visual.setClipping(renderObject, clipping, lociApply, true);
        },
        setWiggle(wiggle) {
            return visual_1.Visual.setWiggle(renderObject, wiggle, lociApply, true);
        },
        setThemeStrength(strength) {
            visual_1.Visual.setThemeStrength(renderObject, strength);
        },
        destroy() {
            dispose === null || dispose === void 0 ? void 0 : dispose(geometry);
            if (renderObject) {
                renderObject.state.disposed = true;
                renderObject = undefined;
            }
        },
        mustRecreate,
    };
}
