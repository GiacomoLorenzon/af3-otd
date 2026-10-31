"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleIndexColorThemeProvider = exports.ParticleIndexColorThemeParams = void 0;
exports.getParticleIndexColorThemeParams = getParticleIndexColorThemeParams;
exports.ParticleIndexColorTheme = ParticleIndexColorTheme;
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const palette_1 = require("../../mol-util/color/palette.js");
const lists_1 = require("../../mol-util/color/lists.js");
const categories_1 = require("./categories.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const DefaultList = 'dark-2';
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Gives every particle a unique color based on its index in the particle list.';
exports.ParticleIndexColorThemeParams = {
    ...(0, palette_1.getPaletteParams)({ type: 'colors', colorList: DefaultList }),
};
function getParticleList(ctx) {
    if (ctx.particles)
        return ctx.particles;
    return undefined;
}
function getParticleIndexColorThemeParams(ctx) {
    const params = param_definition_1.ParamDefinition.clone(exports.ParticleIndexColorThemeParams);
    const particles = getParticleList(ctx);
    if (particles) {
        const { count } = particles;
        if (count > lists_1.ColorLists[DefaultList].list.length) {
            params.palette.defaultValue.name = 'colors';
            params.palette.defaultValue.params = {
                ...params.palette.defaultValue.params,
                list: { kind: 'interpolate', colors: (0, lists_1.getColorListFromName)(DefaultList).list }
            };
        }
    }
    return params;
}
function ParticleIndexColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { count } = particles;
        const palette = (0, palette_1.getPalette)(count, props);
        legend = palette.legend;
        const pick = (index) => index >= 0 && index < count ? palette.color(index) : DefaultColor;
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
        factory: ParticleIndexColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend
    };
}
exports.ParticleIndexColorThemeProvider = {
    name: 'particle-index',
    label: 'Particle Index',
    category: categories_1.ColorThemeCategory.Particle,
    factory: ParticleIndexColorTheme,
    getParams: getParticleIndexColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleIndexColorThemeParams),
    isApplicable: (ctx) => !!getParticleList(ctx)
};
