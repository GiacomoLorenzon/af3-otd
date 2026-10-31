/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Visual } from '../visual.js';
import { getParticleTransforms, Particle } from '../../mol-model/particles/particle-list.js';
import { Geometry } from '../../mol-geo/geometry/geometry.js';
import { Theme } from '../../mol-theme/theme.js';
import { createTransform, createIdentityTransform } from '../../mol-geo/geometry/transform-data.js';
import { createRenderObject } from '../../mol-gl/render-object.js';
import { PickingId } from '../../mol-geo/geometry/picking.js';
import { isEveryLoci, EmptyLoci } from '../../mol-model/loci.js';
import { Interval, OrderedSet } from '../../mol-data/int.js';
import { VisualUpdateState } from '../util.js';
import { ColorTheme } from '../../mol-theme/color.js';
import { ValueCell } from '../../mol-util/index.js';
import { createSizes } from '../../mol-geo/geometry/size-data.js';
import { createColors } from '../../mol-geo/geometry/color-data.js';
import { isPromiseLike } from '../../mol-util/type-helpers.js';
import { createMarkers } from '../../mol-geo/geometry/marker-data.js';
import { SizeTheme } from '../../mol-theme/size.js';
import { BaseGeometry, resolveInstanceGranularity } from '../../mol-geo/geometry/base.js';
export const ParticleParams = {
    ...BaseGeometry.Params,
};
export function createParticleTransform(particles, invariantBoundingSphere, cellSize, batchSize, transformData) {
    const transformArray = getParticleTransforms(particles);
    return createTransform(transformArray, particles.count, invariantBoundingSphere, cellSize, batchSize, transformData);
}
function createParticleRenderObject(particles, geometry, locationIt, theme, props, materialId) {
    const { createValues, createRenderableState } = Geometry.getUtils(geometry);
    const transform = locationIt.nonInstanceable
        ? createIdentityTransform()
        : createParticleTransform(particles, geometry.boundingSphere, props.cellSize, props.batchSize);
    const values = createValues(geometry, transform, locationIt, theme, props);
    const state = createRenderableState(props);
    ValueCell.update(values.boundingSphere, Particle.getBoundary(particles).sphere);
    return createRenderObject(geometry.kind, values, state, materialId);
}
function eachParticleLoci(loci, particles, apply) {
    if (!Particle.isLoci(loci))
        return false;
    if (Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    let changed = false;
    OrderedSet.forEach(loci.indices, idx => {
        if (apply(Interval.ofSingleton(idx)))
            changed = true;
    });
    return changed;
}
export function ParticleVisual(builder, materialId) {
    const { defaultProps, createGeometry, createLocationIterator, getLoci, eachLocation, setUpdateState, overrideTheme, mustRecreate, dispose } = builder;
    const { updateValues, updateBoundingSphere, updateRenderableState, createPositionIterator } = builder.geometryUtils;
    const updateState = VisualUpdateState.create();
    let renderObject;
    let newProps;
    let newTheme;
    let newParticles;
    let currentProps = Object.assign({}, defaultProps);
    let currentTheme = Theme.createEmpty();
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
        VisualUpdateState.reset(updateState);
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
        if (!ColorTheme.areEqual(newTheme.color, currentTheme.color)) {
            updateState.updateColor = true;
        }
        if (!SizeTheme.areEqual(newTheme.size, currentTheme.size)) {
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
                if (resolveInstanceGranularity(newProps.instanceGranularity, groupCount, instanceCount)) {
                    createMarkers(instanceCount, 'instance', renderObject.values);
                }
                else {
                    createMarkers(instanceCount * groupCount, 'groupInstance', renderObject.values);
                }
            }
            if (updateState.updateMatrix) {
                createParticleTransform(newParticles, (newGeometry || geometry).boundingSphere, newProps.cellSize, newProps.batchSize, renderObject.values);
            }
            if (updateState.createGeometry) {
                if (newGeometry) {
                    ValueCell.updateIfChanged(renderObject.values.drawCount, Geometry.getDrawCount(newGeometry));
                    ValueCell.updateIfChanged(renderObject.values.uVertexCount, Geometry.getVertexCount(newGeometry));
                    ValueCell.updateIfChanged(renderObject.values.uGroupCount, locationIt.groupCount);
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
                    createSizes(locationIt, positionIt, effectiveTheme.size, renderObject.values);
                }
            }
            if (updateState.updateColor) {
                createColors(locationIt, positionIt, effectiveTheme.color, renderObject.values);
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
        const instanceGranularity = resolveInstanceGranularity(currentProps.instanceGranularity, locationIt.groupCount, locationIt.instanceCount);
        if (isEveryLoci(loci)) {
            if (instanceGranularity) {
                return apply(Interval.ofBounds(0, locationIt.instanceCount));
            }
            else {
                return apply(Interval.ofBounds(0, locationIt.groupCount * locationIt.instanceCount));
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
                return isPromiseLike(newGeometry) ? newGeometry.then(update) : update(newGeometry);
            }
            else {
                update();
            }
        },
        getLoci(pickingId) {
            if (!renderObject)
                return EmptyLoci;
            if (resolveInstanceGranularity(currentProps.instanceGranularity, locationIt.groupCount, locationIt.instanceCount)) {
                pickingId = { ...pickingId, groupId: PickingId.Null };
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
            return Visual.mark(renderObject, loci, action, lociApply);
        },
        setVisibility(visible) {
            Visual.setVisibility(renderObject, visible);
        },
        setAlphaFactor(alphaFactor) {
            Visual.setAlphaFactor(renderObject, alphaFactor);
        },
        setPickable(pickable) {
            Visual.setPickable(renderObject, pickable);
        },
        setColorOnly(colorOnly) {
            Visual.setColorOnly(renderObject, colorOnly);
        },
        setTransform(matrix, instanceMatrices) {
            Visual.setTransform(renderObject, matrix, instanceMatrices);
        },
        setOverpaint(overpaint) {
            return Visual.setOverpaint(renderObject, overpaint, lociApply, true);
        },
        setTransparency(transparency) {
            return Visual.setTransparency(renderObject, transparency, lociApply, true);
        },
        setEmissive(emissive) {
            return Visual.setEmissive(renderObject, emissive, lociApply, true);
        },
        setSubstance(substance) {
            return Visual.setSubstance(renderObject, substance, lociApply, true);
        },
        setClipping(clipping) {
            return Visual.setClipping(renderObject, clipping, lociApply, true);
        },
        setWiggle(wiggle) {
            return Visual.setWiggle(renderObject, wiggle, lociApply, true);
        },
        setThemeStrength(strength) {
            Visual.setThemeStrength(renderObject, strength);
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
