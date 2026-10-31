"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleHierarchyColorThemeProvider = exports.ParticleHierarchyColorThemeParams = void 0;
exports.getParticleHierarchyColorThemeParams = getParticleHierarchyColorThemeParams;
exports.ParticleHierarchyColorTheme = ParticleHierarchyColorTheme;
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const legend_1 = require("../../mol-util/legend.js");
const distinct_1 = require("../../mol-util/color/distinct.js");
const palette_1 = require("../../mol-util/color/palette.js");
const categories_1 = require("./categories.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Gives every particle compartment a distinct base color and every entity within a compartment a distinct variation of that color.';
exports.ParticleHierarchyColorThemeParams = {
    by: param_definition_1.ParamDefinition.Select('name', param_definition_1.ParamDefinition.arrayToOptions(['name', 'function']), { description: 'Give a distinct color to every entity name or to every entity function' }),
    variability: param_definition_1.ParamDefinition.Numeric(20, { min: 1, max: 180, step: 1 }, { description: 'Hue range of the entity colors around the compartment color' }),
    shift: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 100, step: 1 }, { description: 'Rotate the entity colors within a compartment' }),
    compartmentPalette: param_definition_1.ParamDefinition.MappedStatic('auto', {
        auto: param_definition_1.ParamDefinition.Group({
            compartmentShift: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 100, step: 1 }, { description: 'Rotate the compartment base colors' }),
        }, { isFlat: true }),
        colors: param_definition_1.ParamDefinition.Group({
            list: param_definition_1.ParamDefinition.ColorList('set-1'),
        }, { isFlat: true }),
        generate: param_definition_1.ParamDefinition.Group({
            ...distinct_1.DistinctColorsParams,
            maxCount: param_definition_1.ParamDefinition.Numeric(75, { min: 1, max: 250, step: 1 }),
        }, { isFlat: true }),
    }, {
        options: [
            ['auto', 'Auto'],
            ['colors', 'Color List'],
            ['generate', 'Generate Distinct'],
        ],
        description: 'Base colors of the compartments'
    }),
};
function getParticleList(ctx) {
    var _a;
    if (((_a = ctx.particles) === null || _a === void 0 ? void 0 : _a.compartments) && ctx.particles.entities)
        return ctx.particles;
    return undefined;
}
function getBaseColors(count, props) {
    const p = props.compartmentPalette;
    if (p.name === 'auto')
        return (0, distinct_1.getDistinctBaseColors)(count, p.params.compartmentShift);
    const { color } = (0, palette_1.getPalette)(count, { palette: p });
    const colors = [];
    for (let i = 0; i < count; ++i)
        colors.push(color(i));
    return colors;
}
function getEntityGroups(particles, by) {
    const { count, entities, entityInfo } = particles;
    if (by === 'function') {
        // Entities sharing a function are grouped together, entities without one stay ungrouped.
        const functionNames = [];
        const functionIndex = new Map();
        const entityToGroup = new Map();
        entityInfo === null || entityInfo === void 0 ? void 0 : entityInfo.forEach((info, entityIdx) => {
            if (entityIdx < 0 || info.function === undefined)
                return;
            let gi = functionIndex.get(info.function);
            if (gi === undefined) {
                gi = functionNames.length;
                functionIndex.set(info.function, gi);
                functionNames.push(info.function);
            }
            entityToGroup.set(entityIdx, gi);
        });
        const groups = new Int32Array(count).fill(-1);
        for (let i = 0; i < count; ++i) {
            const gi = entityToGroup.get(entities[i]);
            if (gi !== undefined)
                groups[i] = gi;
        }
        return { groups, getLabel: g => { var _a; return (_a = functionNames[g]) !== null && _a !== void 0 ? _a : `Function ${g}`; } };
    }
    return { groups: entities, getLabel: g => { var _a, _b; return (_b = (_a = entityInfo === null || entityInfo === void 0 ? void 0 : entityInfo.get(g)) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : `Entity ${g}`; } };
}
function buildHierarchyColors(particles, props) {
    var _a, _b;
    const { count, compartments, compartmentInfo } = particles;
    const entityGroups = getEntityGroups(particles, props.by);
    const groups = entityGroups.groups;
    const colorIndex = new Int32Array(count).fill(-1);
    const colors = [];
    const baseLabels = [];
    // Map raw compartment indices to dense sequential indices and collect the
    // distinct entities of each compartment.
    const compartmentMap = new Map();
    const compartmentIds = [];
    const entityMaps = [];
    const hasNoEntity = [];
    for (let i = 0; i < count; ++i) {
        const c = compartments[i];
        if (c < 0)
            continue;
        let ci = compartmentMap.get(c);
        if (ci === undefined) {
            ci = compartmentMap.size;
            compartmentMap.set(c, ci);
            compartmentIds.push(c);
            entityMaps.push(new Map());
            hasNoEntity.push(false);
        }
        const e = groups[i];
        if (e < 0) {
            hasNoEntity[ci] = true;
        }
        else if (!entityMaps[ci].has(e)) {
            entityMaps[ci].set(e, entityMaps[ci].size);
        }
    }
    const compartmentCount = compartmentMap.size;
    const baseColors = getBaseColors(compartmentCount, props);
    const entityOffsets = new Int32Array(compartmentCount);
    const noEntitySlots = new Int32Array(compartmentCount).fill(-1);
    for (let ci = 0; ci < compartmentCount; ++ci) {
        const compartmentLabel = (_b = (_a = compartmentInfo === null || compartmentInfo === void 0 ? void 0 : compartmentInfo.get(compartmentIds[ci])) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : `Compartment ${compartmentIds[ci]}`;
        baseLabels.push(compartmentLabel);
        if (hasNoEntity[ci]) {
            noEntitySlots[ci] = colors.length;
            colors.push(baseColors[ci]);
        }
        entityOffsets[ci] = colors.length;
        const entityCount = entityMaps[ci].size;
        const groupColors = (0, distinct_1.getDistinctGroupColors)(entityCount, baseColors[ci], props.variability, props.shift);
        for (let ei = 0; ei < entityCount; ++ei) {
            colors.push(groupColors[ei]);
        }
    }
    for (let i = 0; i < count; ++i) {
        const c = compartments[i];
        if (c < 0)
            continue;
        const ci = compartmentMap.get(c);
        const e = groups[i];
        colorIndex[i] = e < 0
            ? noEntitySlots[ci]
            : entityOffsets[ci] + entityMaps[ci].get(e);
    }
    return { colorIndex, colors, baseColors, baseLabels };
}
function getParticleHierarchyColorThemeParams(ctx) {
    return exports.ParticleHierarchyColorThemeParams;
}
function ParticleHierarchyColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, colors, baseColors, baseLabels } = buildHierarchyColors(particles, props);
        legend = (0, legend_1.TableLegend)(baseColors.map((c, i) => [baseLabels[i], c]));
        color = (location) => {
            if (particle_list_1.Particle.isLocation(location)) {
                const ci = colorIndex[location.index];
                return ci >= 0 ? colors[ci] : DefaultColor;
            }
            return DefaultColor;
        };
    }
    else {
        color = () => DefaultColor;
    }
    return {
        factory: ParticleHierarchyColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend
    };
}
exports.ParticleHierarchyColorThemeProvider = {
    name: 'particle-hierarchy',
    label: 'Particle Hierarchy',
    category: categories_1.ColorThemeCategory.Particle,
    factory: ParticleHierarchyColorTheme,
    getParams: getParticleHierarchyColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleHierarchyColorThemeParams),
    isApplicable: (ctx) => !!getParticleList(ctx)
};
