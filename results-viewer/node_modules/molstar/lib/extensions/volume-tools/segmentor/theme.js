/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { ColorThemeCategory } from '../../../mol-theme/color/categories.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { Color } from '../../../mol-util/color/index.js';
import { TableLegend } from '../../../mol-util/legend.js';
import { isPositionLocation } from '../../../mol-geo/util/location-iterator.js';
import { makeLabelAtPosition } from '../voxel-labels.js';
import { BodyLabels } from './labels.js';
import { MaxBodyId } from './types.js';
const Description = 'Colors a volume surface by the body each voxel is assigned to.';
export const BodyLabelColorThemeParams = {
    unassignedColor: PD.Color(Color(0x9a9a9a), { description: 'Color of voxels not assigned to any body.' }),
    /** Mirrors `LabelStore.version`; bumping it forces a color update after labels change. */
    version: PD.Numeric(0, {}, { isHidden: true }),
};
export function BodyLabelColorTheme(ctx, props) {
    const volume = ctx.volume;
    const store = volume && BodyLabels.get(volume);
    if (!volume || !store) {
        return {
            factory: BodyLabelColorTheme,
            granularity: 'uniform',
            color: () => props.unassignedColor,
            props,
            description: Description,
        };
    }
    const colors = new Array(MaxBodyId + 1).fill(props.unassignedColor);
    for (const body of store.bodies)
        colors[body.id] = body.color;
    const labelAt = makeLabelAtPosition(volume, store.labels);
    const color = (location) => {
        if (!isPositionLocation(location))
            return props.unassignedColor;
        return colors[labelAt(location.position)];
    };
    return {
        factory: BodyLabelColorTheme,
        granularity: 'vertex',
        preferSmoothing: false,
        color,
        props,
        description: Description,
        contextHash: store.version,
        legend: TableLegend(store.bodies.map(b => [b.name, b.color])),
    };
}
export const BodyLabelColorThemeProvider = {
    name: 'body-label',
    label: 'Body Label',
    category: ColorThemeCategory.Misc,
    factory: BodyLabelColorTheme,
    getParams: () => BodyLabelColorThemeParams,
    defaultValues: PD.getDefaultValues(BodyLabelColorThemeParams),
    // Applicable to any volume so the theme survives param normalisation before labels exist.
    isApplicable: (ctx) => !!ctx.volume,
};
