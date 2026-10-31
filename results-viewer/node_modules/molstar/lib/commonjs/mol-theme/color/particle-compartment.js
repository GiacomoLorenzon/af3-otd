"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleCompartmentColorThemeProvider = exports.ParticleCompartmentColorThemeParams = void 0;
exports.getParticleCompartmentColorThemeParams = getParticleCompartmentColorThemeParams;
exports.ParticleCompartmentColorTheme = ParticleCompartmentColorTheme;
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const palette_1 = require("../../mol-util/color/palette.js");
const lists_1 = require("../../mol-util/color/lists.js");
const categories_1 = require("./categories.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const DefaultList = 'dark-2';
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Gives every unique particle compartment a distinct color.';
exports.ParticleCompartmentColorThemeParams = {
    ...(0, palette_1.getPaletteParams)({ type: 'colors', colorList: DefaultList }),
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
function getParticleCompartmentColorThemeParams(ctx) {
    var _a, _b;
    const params = param_definition_1.ParamDefinition.clone(exports.ParticleCompartmentColorThemeParams);
    const particles = getParticleList(ctx);
    if (particles) {
        const compartmentCount = (_b = (_a = particles.compartmentInfo) === null || _a === void 0 ? void 0 : _a.size) !== null && _b !== void 0 ? _b : 0;
        if (compartmentCount > lists_1.ColorLists[DefaultList].list.length) {
            params.palette.defaultValue.name = 'colors';
            params.palette.defaultValue.params = {
                ...params.palette.defaultValue.params,
                list: { kind: 'interpolate', colors: (0, lists_1.getColorListFromName)(DefaultList).list }
            };
        }
    }
    return params;
}
function ParticleCompartmentColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, compartmentCount } = buildCompartmentColorIndex(particles);
        const palette = (0, palette_1.getPalette)(compartmentCount, props);
        legend = palette.legend;
        const pick = (particleIndex) => {
            const ci = colorIndex[particleIndex];
            return ci >= 0 ? palette.color(ci) : DefaultColor;
        };
        color = (location) => {
            if (particle_list_1.Particle.isLocation(location)) {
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
exports.ParticleCompartmentColorThemeProvider = {
    name: 'particle-compartment',
    label: 'Particle Compartment',
    category: categories_1.ColorThemeCategory.Particle,
    factory: ParticleCompartmentColorTheme,
    getParams: getParticleCompartmentColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleCompartmentColorThemeParams),
    isApplicable: (ctx) => { var _a; return !!getParticleList(ctx) && ((_a = ctx.particles) === null || _a === void 0 ? void 0 : _a.compartments) !== undefined; }
};
