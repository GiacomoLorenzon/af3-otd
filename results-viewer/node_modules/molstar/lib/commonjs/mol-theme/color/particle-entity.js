"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleEntityColorThemeProvider = exports.ParticleEntityColorThemeParams = void 0;
exports.getParticleEntityColorThemeParams = getParticleEntityColorThemeParams;
exports.ParticleEntityColorTheme = ParticleEntityColorTheme;
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const palette_1 = require("../../mol-util/color/palette.js");
const lists_1 = require("../../mol-util/color/lists.js");
const categories_1 = require("./categories.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const DefaultList = 'dark-2';
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Gives every unique particle entity a distinct color.';
exports.ParticleEntityColorThemeParams = {
    by: param_definition_1.ParamDefinition.Select('name', param_definition_1.ParamDefinition.arrayToOptions(['name', 'function']), { description: 'Give a distinct color to every entity name or to every entity function' }),
    ...(0, palette_1.getPaletteParams)({ type: 'colors', colorList: DefaultList }),
};
function getParticleList(ctx) {
    if (ctx.particles)
        return ctx.particles;
    return undefined;
}
function getEntityCount(particles, by) {
    const { entities, entityInfo } = particles;
    if (!entities)
        return 0;
    if (by === 'function') {
        const functions = new Set();
        entityInfo === null || entityInfo === void 0 ? void 0 : entityInfo.forEach(info => {
            if (info.function)
                functions.add(info.function);
        });
        return functions.size;
    }
    if (entityInfo)
        return entityInfo.size;
    const entitySet = new Set();
    for (let i = 0, il = entities.length; i < il; ++i) {
        if (entities[i] >= 0)
            entitySet.add(entities[i]);
    }
    return entitySet.size;
}
function buildEntityColorIndex(particles, by) {
    var _a;
    const { count, entities, entityInfo } = particles;
    const colorIndex = new Int32Array(count).fill(-1);
    if (!entities)
        return { colorIndex, entityCount: 0 };
    if (by === 'function') {
        // Entities sharing a function get the same color, entities without one stay uncolored.
        const functionSet = new Map();
        const entityToColorIdx = new Map();
        entityInfo === null || entityInfo === void 0 ? void 0 : entityInfo.forEach((info, entityIdx) => {
            if (entityIdx < 0 || info.function === undefined)
                return;
            if (!functionSet.has(info.function))
                functionSet.set(info.function, functionSet.size);
            entityToColorIdx.set(entityIdx, functionSet.get(info.function));
        });
        for (let i = 0; i < count; ++i) {
            const ci = entityToColorIdx.get(entities[i]);
            if (ci !== undefined)
                colorIndex[i] = ci;
        }
        return { colorIndex, entityCount: functionSet.size };
    }
    // Map raw entity indices to dense sequential palette indices.
    const entitySet = new Map();
    if (entityInfo) {
        entityInfo.forEach((_, entityIdx) => {
            if (entityIdx >= 0 && !entitySet.has(entityIdx)) {
                entitySet.set(entityIdx, entitySet.size);
            }
        });
    }
    else {
        for (let i = 0; i < count; ++i) {
            const e = entities[i];
            if (e >= 0 && !entitySet.has(e))
                entitySet.set(e, entitySet.size);
        }
    }
    for (let i = 0; i < count; ++i) {
        const e = entities[i];
        if (e >= 0)
            colorIndex[i] = (_a = entitySet.get(e)) !== null && _a !== void 0 ? _a : -1;
    }
    return { colorIndex, entityCount: entitySet.size };
}
function getParticleEntityColorThemeParams(ctx) {
    const params = param_definition_1.ParamDefinition.clone(exports.ParticleEntityColorThemeParams);
    const particles = getParticleList(ctx);
    if (particles) {
        const entityCount = getEntityCount(particles, params.by.defaultValue);
        if (entityCount > lists_1.ColorLists[DefaultList].list.length) {
            params.palette.defaultValue.name = 'colors';
            params.palette.defaultValue.params = {
                ...params.palette.defaultValue.params,
                list: { kind: 'interpolate', colors: (0, lists_1.getColorListFromName)(DefaultList).list }
            };
        }
    }
    return params;
}
function ParticleEntityColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, entityCount } = buildEntityColorIndex(particles, props.by);
        const palette = (0, palette_1.getPalette)(entityCount, props);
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
        factory: ParticleEntityColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend
    };
}
exports.ParticleEntityColorThemeProvider = {
    name: 'particle-entity',
    label: 'Particle Entity',
    category: categories_1.ColorThemeCategory.Particle,
    factory: ParticleEntityColorTheme,
    getParams: getParticleEntityColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleEntityColorThemeParams),
    isApplicable: (ctx) => { var _a; return !!getParticleList(ctx) && ((_a = ctx.particles) === null || _a === void 0 ? void 0 : _a.entityInfo) !== undefined; }
};
