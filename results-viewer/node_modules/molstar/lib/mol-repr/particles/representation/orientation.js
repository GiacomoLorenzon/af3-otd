/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { Color } from '../../../mol-util/color/index.js';
import { ColorNames } from '../../../mol-util/color/names.js';
import { UniformSizeTheme } from '../../../mol-theme/size/uniform.js';
import { Lines } from '../../../mol-geo/geometry/lines/lines.js';
import { LinesBuilder } from '../../../mol-geo/geometry/lines/lines-builder.js';
import { LocationIterator } from '../../../mol-geo/util/location-iterator.js';
import { Particle } from '../../../mol-model/particles/particle-list.js';
import { EmptyLoci } from '../../../mol-model/loci.js';
import { Interval, OrderedSet } from '../../../mol-data/int.js';
import { Representation } from '../../representation.js';
import { ParticleRepresentation, ParticleRepresentationProvider } from '../representation.js';
import { ParticleVisual } from '../visual.js';
import { Vec3 } from '../../../mol-math/linear-algebra/3d/vec3.js';
import { Mat4 } from '../../../mol-math/linear-algebra/3d/mat4.js';
import { Quat } from '../../../mol-math/linear-algebra/3d/quat.js';
// ---- Axes visual (3 orientation lines per particle, baked/non-instanced) -----
const AxisLengthOptions = { min: 0.1, max: 1000, step: 0.1 };
export const AxesParticlesParams = {
    ...Lines.Params,
    axisLength: PD.Numeric(10, AxisLengthOptions, { description: 'Length of the particle orientation axes.' }),
    xColor: PD.Color(ColorNames.red),
    yColor: PD.Color(ColorNames.green),
    zColor: PD.Color(ColorNames.blue),
};
function axisColorTheme(props) {
    const colors = [props.xColor, props.yColor, props.zColor];
    const theme = {
        factory: (() => theme),
        granularity: 'group',
        color: (location) => {
            const g = location.groupIndex;
            if (g !== undefined && g >= 0 && g < 3)
                return colors[g];
            return Color(0xCCCCCC);
        },
        props: {},
    };
    return theme;
}
const _m = Mat4();
const _q = Quat();
const _pos = Vec3();
const _end = Vec3();
function createAxesGeometry(_ctx, particles, _theme, props, lines) {
    const { count, coordinates, rotations } = particles;
    const { axisLength } = props;
    const segmentCount = Math.max(1, count * 3);
    const builder = LinesBuilder.create(segmentCount, Math.max(1, Math.ceil(segmentCount / 10)), lines);
    for (let i = 0; i < count; ++i) {
        Vec3.fromArray(_pos, coordinates, i * 3);
        if (rotations) {
            const o = i * 4;
            Quat.set(_q, rotations[o], rotations[o + 1], rotations[o + 2], rotations[o + 3]);
            Mat4.fromQuat(_m, _q);
        }
        else {
            Mat4.setIdentity(_m);
        }
        const basis = Mat4.extractBasis(_m);
        Vec3.scaleAndAdd(_end, _pos, basis.x, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 0);
        Vec3.scaleAndAdd(_end, _pos, basis.y, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 1);
        Vec3.scaleAndAdd(_end, _pos, basis.z, axisLength);
        builder.add(_pos[0], _pos[1], _pos[2], _end[0], _end[1], _end[2], i * 3 + 2);
    }
    const result = builder.getLines();
    result.setBoundingSphere(Particle.getBoundary(particles).sphere);
    return result;
}
function createAxesLocationIterator(particles, _geometry) {
    const { count } = particles;
    const location = Object.assign(Particle.Location(particles, 0), { groupIndex: 0 });
    return LocationIterator(count * 3, 1, 1, (groupIndex) => {
        location.index = Math.floor(groupIndex / 3);
        location.groupIndex = groupIndex % 3;
        return location;
    }, true /* nonInstanceable */);
}
function getAxesLoci(pickingId, particles, _props, id, _geometry) {
    const { objectId, groupId } = pickingId;
    if (id !== objectId)
        return EmptyLoci;
    const particleIdx = Math.floor(groupId / 3);
    if (groupId < 0 || particleIdx >= particles.count)
        return EmptyLoci;
    return Particle.Loci(particles, OrderedSet.ofSingleton(particleIdx));
}
function eachAxesLoci(loci, particles, _props, apply, _geometry) {
    if (!Particle.isLoci(loci))
        return false;
    if (Particle.isLociEmpty(loci))
        return false;
    if (loci.particles !== particles)
        return false;
    let changed = false;
    OrderedSet.forEach(loci.indices, idx => {
        // Each particle maps to 3 consecutive group slots (one per axis).
        const start = idx * 3;
        if (apply(Interval.ofBounds(start, start + 3)))
            changed = true;
    });
    return changed;
}
export function AxesParticlesVisual(materialId, _particles, _props, _webgl) {
    return ParticleVisual({
        defaultProps: PD.getDefaultValues(AxesParticlesParams),
        createGeometry: createAxesGeometry,
        createLocationIterator: createAxesLocationIterator,
        getLoci: getAxesLoci,
        eachLocation: eachAxesLoci,
        setUpdateState: (state, newParticles, currentParticles, newProps, currentProps) => {
            // axis lines are baked from particle coordinates/rotations, so any new particle data requires rebuilding the geometry
            if (newParticles !== currentParticles || newProps.axisLength !== currentProps.axisLength) {
                state.createGeometry = true;
            }
            if (newProps.xColor !== currentProps.xColor ||
                newProps.yColor !== currentProps.yColor ||
                newProps.zColor !== currentProps.zColor) {
                state.updateColor = true;
            }
        },
        overrideTheme: (_theme, props) => ({
            color: axisColorTheme(props),
            size: UniformSizeTheme({}, { value: 1 }),
        }),
        geometryUtils: Lines.Utils,
    }, materialId);
}
// ---- OrientationParticles representation ------------------------------------
function getAllLoci(particles) {
    const { count } = particles;
    if (count === 0)
        return EmptyLoci;
    return Particle.Loci(particles, OrderedSet.ofBounds(0, count));
}
const OrientationParticlesVisualKinds = ['axes'];
const OrientationVisuals = {
    'axes': (ctx, getParams) => ParticleRepresentation('Axes', ctx, getParams, AxesParticlesVisual, getAllLoci),
};
export const OrientationParticlesParams = {
    ...AxesParticlesParams,
    visuals: PD.MultiSelect(['axes'], PD.arrayToOptions(OrientationParticlesVisualKinds)),
};
export function getOrientationParticlesParams(_ctx, data) {
    const hasRotations = !!data.rotations;
    return {
        ...OrientationParticlesParams,
        visuals: PD.MultiSelect(hasRotations ? ['axes'] : [], PD.arrayToOptions(OrientationParticlesVisualKinds)),
    };
}
export function OrientationParticlesRepresentation(ctx, getParams) {
    return Representation.createMulti('Orientation Particles', ctx, getParams, Representation.StateBuilder, OrientationVisuals);
}
export const OrientationParticlesRepresentationProvider = ParticleRepresentationProvider({
    name: 'orientation',
    label: 'Orientation',
    description: 'Displays particle orientation axes.',
    factory: OrientationParticlesRepresentation,
    getParams: getOrientationParticlesParams,
    defaultValues: PD.getDefaultValues(OrientationParticlesParams),
    defaultColorTheme: { name: 'particle-index' },
    defaultSizeTheme: { name: 'particle-size' },
    isApplicable: (data) => data.count > 0 && !!data.rotations,
});
