"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleAttributeColorThemeProvider = exports.ParticleAttributeColorThemeParams = void 0;
exports.getParticleAttributeColorThemeParams = getParticleAttributeColorThemeParams;
exports.ParticleAttributeColorTheme = ParticleAttributeColorTheme;
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const categories_1 = require("./categories.js");
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Colors particles by a per-particle scalar attribute (e.g. score, class, CC).';
function getParticleList(ctx) {
    if (ctx.particles)
        return ctx.particles;
    return undefined;
}
exports.ParticleAttributeColorThemeParams = {
    attribute: param_definition_1.ParamDefinition.Select('', [['', 'None']]),
    domain: param_definition_1.ParamDefinition.MappedStatic('auto', {
        auto: param_definition_1.ParamDefinition.Group({}),
        custom: param_definition_1.ParamDefinition.Interval([0, 1], { step: 0.001 }),
    }),
    list: param_definition_1.ParamDefinition.ColorList('red-white-blue', { presetKind: 'scale' }),
};
function getParticleAttributeColorThemeParams(ctx) {
    const params = param_definition_1.ParamDefinition.clone(exports.ParticleAttributeColorThemeParams);
    const particles = getParticleList(ctx);
    if ((particles === null || particles === void 0 ? void 0 : particles.attributes) && particles.attributes.size > 0) {
        const options = [];
        particles.attributes.forEach((attr, key) => {
            if (['int', 'float'].includes(attr.column.schema.valueType)) {
                options.push([key, attr.label]);
            }
        });
        if (options.length > 0) {
            params.attribute = param_definition_1.ParamDefinition.Select(options[0][0], options);
        }
    }
    return params;
}
function ParticleAttributeColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles === null || particles === void 0 ? void 0 : particles.attributes) {
        const attr = particles.attributes.get(props.attribute);
        if (attr) {
            const domain = props.domain.name === 'custom'
                ? props.domain.params
                : [attr.min, attr.max];
            const scale = color_1.ColorScale.create({
                reverse: false,
                domain,
                listOrName: props.list.colors,
            });
            legend = scale.legend;
            const pick = (index) => {
                if (index < 0 || index >= attr.column.rowCount)
                    return DefaultColor;
                return scale.color(attr.column.value(index));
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
    }
    else {
        color = () => DefaultColor;
    }
    return {
        factory: ParticleAttributeColorTheme,
        granularity: 'instance',
        color,
        props,
        description: Description,
        legend,
    };
}
exports.ParticleAttributeColorThemeProvider = {
    name: 'particle-attribute',
    label: 'Particle Attribute',
    category: categories_1.ColorThemeCategory.Particle,
    factory: ParticleAttributeColorTheme,
    getParams: getParticleAttributeColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleAttributeColorThemeParams),
    isApplicable: (ctx) => {
        const p = getParticleList(ctx);
        return !!(p === null || p === void 0 ? void 0 : p.attributes) && p.attributes.size > 0;
    },
};
