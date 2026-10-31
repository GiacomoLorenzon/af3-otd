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
const Description = 'Gives every unique particle entity a distinct color.';
export const ParticleEntityColorThemeParams = {
    by: PD.Select('name', PD.arrayToOptions(['name', 'function']), { description: 'Give a distinct color to every entity name or to every entity function' }),
    ...getPaletteParams({ type: 'colors', colorList: DefaultList }),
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
export function getParticleEntityColorThemeParams(ctx) {
    const params = PD.clone(ParticleEntityColorThemeParams);
    const particles = getParticleList(ctx);
    if (particles) {
        const entityCount = getEntityCount(particles, params.by.defaultValue);
        if (entityCount > ColorLists[DefaultList].list.length) {
            params.palette.defaultValue.name = 'colors';
            params.palette.defaultValue.params = {
                ...params.palette.defaultValue.params,
                list: { kind: 'interpolate', colors: getColorListFromName(DefaultList).list }
            };
        }
    }
    return params;
}
export function ParticleEntityColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, entityCount } = buildEntityColorIndex(particles, props.by);
        const palette = getPalette(entityCount, props);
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
        factory: ParticleEntityColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend
    };
}
export const ParticleEntityColorThemeProvider = {
    name: 'particle-entity',
    label: 'Particle Entity',
    category: ColorThemeCategory.Particle,
    factory: ParticleEntityColorTheme,
    getParams: getParticleEntityColorThemeParams,
    defaultValues: PD.getDefaultValues(ParticleEntityColorThemeParams),
    isApplicable: (ctx) => { var _a; return !!getParticleList(ctx) && ((_a = ctx.particles) === null || _a === void 0 ? void 0 : _a.entityInfo) !== undefined; }
};
