/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Color, ColorScale } from '../../mol-util/color/index.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ColorThemeCategory } from './categories.js';
import { Particle } from '../../mol-model/particles/particle-list.js';
const DefaultColor = Color(0xCCCCCC);
const Description = 'Colors particles by a per-particle scalar attribute (e.g. score, class, CC).';
function getParticleList(ctx) {
    if (ctx.particles)
        return ctx.particles;
    return undefined;
}
export const ParticleAttributeColorThemeParams = {
    attribute: PD.Select('', [['', 'None']]),
    domain: PD.MappedStatic('auto', {
        auto: PD.Group({}),
        custom: PD.Interval([0, 1], { step: 0.001 }),
    }),
    list: PD.ColorList('red-white-blue', { presetKind: 'scale' }),
};
export function getParticleAttributeColorThemeParams(ctx) {
    const params = PD.clone(ParticleAttributeColorThemeParams);
    const particles = getParticleList(ctx);
    if ((particles === null || particles === void 0 ? void 0 : particles.attributes) && particles.attributes.size > 0) {
        const options = [];
        particles.attributes.forEach((attr, key) => {
            if (['int', 'float'].includes(attr.column.schema.valueType)) {
                options.push([key, attr.label]);
            }
        });
        if (options.length > 0) {
            params.attribute = PD.Select(options[0][0], options);
        }
    }
    return params;
}
export function ParticleAttributeColorTheme(ctx, props) {
    let color;
    let legend;
    const particles = getParticleList(ctx);
    if (particles === null || particles === void 0 ? void 0 : particles.attributes) {
        const attr = particles.attributes.get(props.attribute);
        if (attr) {
            const domain = props.domain.name === 'custom'
                ? props.domain.params
                : [attr.min, attr.max];
            const scale = ColorScale.create({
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
                if (Particle.isLocation(location)) {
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
export const ParticleAttributeColorThemeProvider = {
    name: 'particle-attribute',
    label: 'Particle Attribute',
    category: ColorThemeCategory.Particle,
    factory: ParticleAttributeColorTheme,
    getParams: getParticleAttributeColorThemeParams,
    defaultValues: PD.getDefaultValues(ParticleAttributeColorThemeParams),
    isApplicable: (ctx) => {
        const p = getParticleList(ctx);
        return !!(p === null || p === void 0 ? void 0 : p.attributes) && p.attributes.size > 0;
    },
};
