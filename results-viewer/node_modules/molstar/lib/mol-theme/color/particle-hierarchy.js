/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Color } from '../../mol-util/color/index.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { TableLegend } from '../../mol-util/legend.js';
import { DistinctColorsParams, getDistinctBaseColors, getDistinctGroupColors } from '../../mol-util/color/distinct.js';
import { getPalette } from '../../mol-util/color/palette.js';
import { ColorThemeCategory } from './categories.js';
import { Particle } from '../../mol-model/particles/particle-list.js';
const DefaultColor = Color(0xCCCCCC);
const Description = 'Gives every particle compartment a distinct base color and every entity within a compartment a distinct variation of that color.';
export const ParticleHierarchyColorThemeParams = {
    by: PD.Select('name', PD.arrayToOptions(['name', 'function']), { description: 'Give a distinct color to every entity name or to every entity function' }),
    variability: PD.Numeric(20, { min: 1, max: 180, step: 1 }, { description: 'Hue range of the entity colors around the compartment color' }),
    shift: PD.Numeric(0, { min: 0, max: 100, step: 1 }, { description: 'Rotate the entity colors within a compartment' }),
    compartmentPalette: PD.MappedStatic('auto', {
        auto: PD.Group({
            compartmentShift: PD.Numeric(0, { min: 0, max: 100, step: 1 }, { description: 'Rotate the compartment base colors' }),
        }, { isFlat: true }),
        colors: PD.Group({
            list: PD.ColorList('set-1'),
        }, { isFlat: true }),
        generate: PD.Group({
            ...DistinctColorsParams,
            maxCount: PD.Numeric(75, { min: 1, max: 250, step: 1 }),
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
        return getDistinctBaseColors(count, p.params.compartmentShift);
    const { color } = getPalette(count, { palette: p });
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
        const groupColors = getDistinctGroupColors(entityCount, baseColors[ci], props.variability, props.shift);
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
export function getParticleHierarchyColorThemeParams(ctx) {
    return ParticleHierarchyColorThemeParams;
}
export function ParticleHierarchyColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles) {
        const { colorIndex, colors, baseColors, baseLabels } = buildHierarchyColors(particles, props);
        legend = TableLegend(baseColors.map((c, i) => [baseLabels[i], c]));
        color = (location) => {
            if (Particle.isLocation(location)) {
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
export const ParticleHierarchyColorThemeProvider = {
    name: 'particle-hierarchy',
    label: 'Particle Hierarchy',
    category: ColorThemeCategory.Particle,
    factory: ParticleHierarchyColorTheme,
    getParams: getParticleHierarchyColorThemeParams,
    defaultValues: PD.getDefaultValues(ParticleHierarchyColorThemeParams),
    isApplicable: (ctx) => !!getParticleList(ctx)
};
