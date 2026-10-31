"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BodyLabelColorThemeProvider = exports.BodyLabelColorThemeParams = void 0;
exports.BodyLabelColorTheme = BodyLabelColorTheme;
const categories_1 = require("../../../mol-theme/color/categories.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const color_1 = require("../../../mol-util/color/index.js");
const legend_1 = require("../../../mol-util/legend.js");
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const voxel_labels_1 = require("../voxel-labels.js");
const labels_1 = require("./labels.js");
const types_1 = require("./types.js");
const Description = 'Colors a volume surface by the body each voxel is assigned to.';
exports.BodyLabelColorThemeParams = {
    unassignedColor: param_definition_1.ParamDefinition.Color((0, color_1.Color)(0x9a9a9a), { description: 'Color of voxels not assigned to any body.' }),
    /** Mirrors `LabelStore.version`; bumping it forces a color update after labels change. */
    version: param_definition_1.ParamDefinition.Numeric(0, {}, { isHidden: true }),
};
function BodyLabelColorTheme(ctx, props) {
    const volume = ctx.volume;
    const store = volume && labels_1.BodyLabels.get(volume);
    if (!volume || !store) {
        return {
            factory: BodyLabelColorTheme,
            granularity: 'uniform',
            color: () => props.unassignedColor,
            props,
            description: Description,
        };
    }
    const colors = new Array(types_1.MaxBodyId + 1).fill(props.unassignedColor);
    for (const body of store.bodies)
        colors[body.id] = body.color;
    const labelAt = (0, voxel_labels_1.makeLabelAtPosition)(volume, store.labels);
    const color = (location) => {
        if (!(0, location_iterator_1.isPositionLocation)(location))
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
        legend: (0, legend_1.TableLegend)(store.bodies.map(b => [b.name, b.color])),
    };
}
exports.BodyLabelColorThemeProvider = {
    name: 'body-label',
    label: 'Body Label',
    category: categories_1.ColorThemeCategory.Misc,
    factory: BodyLabelColorTheme,
    getParams: () => exports.BodyLabelColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.BodyLabelColorThemeParams),
    // Applicable to any volume so the theme survives param normalisation before labels exist.
    isApplicable: (ctx) => !!ctx.volume,
};
