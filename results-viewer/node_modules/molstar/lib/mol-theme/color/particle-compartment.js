/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Color } from '../../mol-util/color/index.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { getPaletteParams, getPalette } from '../../mol-util/color/palette.js';
import { ColorLists, getColorListFromName } from '../../mol-util/color/lists.js';
import { ColorThemeCategory } from './categories.js';
import { Particle } from '../../mol-model/particles/particle-list.js';
const DefaultList = 'dark-2';
const DefaultColor = Color(0xCCCCCC);
const Description = 'Gives every unique particle compartment a distinct color.';
export const ParticleCompartmentColorThemeParams = {
    ...getPaletteParams({ type: 'colors', colorList: DefaultList }),
};
function getParticleList(ctx) {
    if (ctx.particles)
        return ctx.particles;
    return undefined;
}
function buildCompartmentColorIndex(particles) {
    const { count, compartments } = particles;
    const colorIndex = new Int32Array(count).fill(-1);
    if (!compartments)
        return { colorIndex, compartmentCount: 0 };
    // Map raw compartment indices to dense sequential palette indices.
    const compartmentSet = new Map();
    for (let i = 0; i < count; ++i) {
        const c = compartments[i];
        if (c >= 0 && !compartmentSet.has(c))
            compartmentSet.set(c, compartmentSet.size);
    }
    for (let i = 0; i < count; ++i) {
        const c = compartments[i];
        if (c >= 0)
            colorIndex[i] = compartmentSet.get(c);
    }
    return { colorIndex, compartmentCount: compartmentSet.size };
}
export function getParticleCompartmentColorThemeParams(ctx) {
    var _a, _b;
    const params = PD.clone(ParticleCompartmentColorThemeParams);
    const particles = getParticleList(ctx);
    if (particles) {
        const compartmentCount = (_b = (_a = particles.compartmentInfo) === null || _a === void 0 ? void 0 : _a.size) !== null && _b !== void 0 ? _b : 0;
        if (compartmentCount > ColorLists[DefaultList].list.length) {
            params.palette.defaultValue.name = 'colors';
            params.palette.defaultValue.params = {
                ...params.palette.defaultValue.params,
                list: { kind: 'interpolate', colors: getColorListFromName(DefaultList).list }
            };
        }
    }
    return params;
}
export function ParticleCompartmentColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, compartmentCount } = buildCompartmentColorIndex(particles);
        const palette = getPalette(compartmentCount, props);
        legend = palette.legend;
        const pick = (particleIndex) => {
            const ci = colorIndex[particleIndex];
            return ci >= 0 ? palette.color(ci) : DefaultColor;
        };
        color = (location) => {
            if (Particle.isLocation(location)) {
                return pick(location.index);
            }
            return DefaultColor;
        };
    }
    else {
        color = () => DefaultColor;
    }
    return {
        factory: ParticleCompartmentColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend
    };
}
export const ParticleCompartmentColorThemeProvider = {
    name: 'particle-compartment',
    label: 'Particle Compartment',
    category: ColorThemeCategory.Particle,
    factory: ParticleCompartmentColorTheme,
    getParams: getParticleCompartmentColorThemeParams,
    defaultValues: PD.getDefaultValues(ParticleCompartmentColorThemeParams),
    isApplicable: (ctx) => { var _a; return !!getParticleList(ctx) && ((_a = ctx.particles) === null || _a === void 0 ? void 0 : _a.compartments) !== undefined; }
};
