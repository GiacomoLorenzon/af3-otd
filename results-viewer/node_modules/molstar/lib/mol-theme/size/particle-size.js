/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Particle } from '../../mol-model/particles/particle-list.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
const Description = `Assigns a size based on the per-particle bounding sphere radius stored in the particle list. Falls back to a uniform default size when no radius data is available.`;
export const ParticleSizeThemeParams = {
    scale: PD.Numeric(1.0, { min: 0, max: 100, step: 0.1 }),
    defaultSize: PD.Numeric(1.0, { min: 0, max: 1000, step: 0.1 }),
};
export function getParticleSizeThemeParams(ctx) {
    return ParticleSizeThemeParams;
}
export function ParticleSizeTheme(ctx, props) {
    function size(location) {
        var _a, _b;
        let s = props.defaultSize;
        if (Particle.isLocation(location)) {
            const { particles, index } = location;
            s = (_b = (_a = particles.radii) === null || _a === void 0 ? void 0 : _a[index]) !== null && _b !== void 0 ? _b : props.defaultSize;
        }
        return s * props.scale;
    }
    return {
        factory: ParticleSizeTheme,
        granularity: 'groupInstance',
        size,
        props,
        description: Description
    };
}
export const ParticleSizeThemeProvider = {
    name: 'particle-size',
    label: 'Particle Size',
    category: '',
    factory: ParticleSizeTheme,
    getParams: getParticleSizeThemeParams,
    defaultValues: PD.getDefaultValues(ParticleSizeThemeParams),
    isApplicable: (ctx) => !!ctx.particles,
};
