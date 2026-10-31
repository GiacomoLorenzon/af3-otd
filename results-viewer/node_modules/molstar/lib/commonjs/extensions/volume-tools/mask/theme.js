"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MaskSelectionColorThemeProvider = exports.MaskSelectionColorThemeParams = void 0;
exports.MaskSelectionColorTheme = MaskSelectionColorTheme;
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const categories_1 = require("../../../mol-theme/color/categories.js");
const color_1 = require("../../../mol-util/color/index.js");
const legend_1 = require("../../../mol-util/legend.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const voxel_labels_1 = require("../voxel-labels.js");
const selection_1 = require("./selection.js");
const Description = 'Colors a volume surface by whether each voxel is selected by the current view polygons.';
exports.MaskSelectionColorThemeParams = {
    selectedColor: param_definition_1.ParamDefinition.Color((0, color_1.Color)(0xff6b00), { description: 'Color of voxels the polygons select.' }),
    unselectedColor: param_definition_1.ParamDefinition.Color((0, color_1.Color)(0xcccccc), { description: 'Color of voxels the polygons leave out; matches the default uniform volume color.' }),
    /** Mirrors `SelectionStore.version`; bumping it forces a color update after the selection changes. */
    version: param_definition_1.ParamDefinition.Numeric(0, {}, { isHidden: true }),
};
function MaskSelectionColorTheme(ctx, props) {
    const volume = ctx.volume;
    const store = volume && selection_1.MaskSelection.get(volume);
    if (!volume || !store) {
        return {
            factory: MaskSelectionColorTheme,
            granularity: 'uniform',
            color: () => props.unselectedColor,
            props,
            description: Description,
        };
    }
    const colors = [props.unselectedColor, props.selectedColor];
    const selectedAt = (0, voxel_labels_1.makeLabelAtPosition)(volume, store.selected);
    const color = (location) => {
        if (!(0, location_iterator_1.isPositionLocation)(location))
            return props.unselectedColor;
        return colors[selectedAt(location.position)];
    };
    return {
        factory: MaskSelectionColorTheme,
        granularity: 'vertex',
        preferSmoothing: false,
        color,
        props,
        description: Description,
        contextHash: store.version,
        legend: (0, legend_1.TableLegend)([['Selected', props.selectedColor], ['Not selected', props.unselectedColor]]),
    };
}
exports.MaskSelectionColorThemeProvider = {
    name: 'mask-selection',
    label: 'Mask Selection',
    category: categories_1.ColorThemeCategory.Misc,
    factory: MaskSelectionColorTheme,
    getParams: () => exports.MaskSelectionColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.MaskSelectionColorThemeParams),
    // Applicable to any volume so the theme survives param normalisation before a selection exists.
    isApplicable: (ctx) => !!ctx.volume,
};
