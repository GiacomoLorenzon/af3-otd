"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MVSSplitUniformColorThemeProvider = exports.MVSSplitUniformColorThemeParams = exports.SplitColorProp = void 0;
exports.MVSSplitUniformColorTheme = MVSSplitUniformColorTheme;
const categories_1 = require("../../../mol-theme/color/categories.js");
const color_1 = require("../../../mol-util/color/index.js");
const names_1 = require("../../../mol-util/color/names.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const utils_1 = require("../helpers/utils.js");
const is_mvs_model_prop_1 = require("./is-mvs-model-prop.js");
/** Return parameter definition for `SplitColorProp` */
function PDSplitColor(info) {
    return param_definition_1.ParamDefinition.MappedStatic('oneColor', {
        oneColor: param_definition_1.ParamDefinition.Group({
            color: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: ' ' }),
        }, { isFlat: true }),
        splitColor: param_definition_1.ParamDefinition.Group({
            color1: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: '1' }),
            color2: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: '2' }),
        }, { isFlat: true }),
    }, info);
}
/** Return parameter definition for `OptionalSplitColorProp` */
function PDOptionalSplitColor(info) {
    return param_definition_1.ParamDefinition.MappedStatic('none', {
        none: param_definition_1.ParamDefinition.EmptyGroup(),
        oneColor: param_definition_1.ParamDefinition.Group({
            color: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: ' ' }),
        }, { isFlat: true }),
        splitColor: param_definition_1.ParamDefinition.Group({
            color1: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: '1' }),
            color2: param_definition_1.ParamDefinition.Color(names_1.ColorNames.white, { label: '2' }),
        }, { isFlat: true }),
    }, info);
}
const FALLBACK_COLOR = names_1.ColorNames.black;
const _tmpColors = [undefined, undefined];
/** Color parameter which allows regular color or split color (or optionally no color) */
exports.SplitColorProp = {
    PD: PDSplitColor,
    PDOptional: PDOptionalSplitColor,
    fromString(colorString) {
        var _a, _b, _c;
        if (colorString == null) {
            return this.none();
        }
        utils_1.SplitColor.decodeTo(colorString, _tmpColors);
        if (_tmpColors[0] === _tmpColors[1]) {
            return { name: 'oneColor', params: { color: (_a = _tmpColors[0]) !== null && _a !== void 0 ? _a : FALLBACK_COLOR } };
        }
        else {
            return { name: 'splitColor', params: { color1: (_b = _tmpColors[0]) !== null && _b !== void 0 ? _b : FALLBACK_COLOR, color2: (_c = _tmpColors[1]) !== null && _c !== void 0 ? _c : FALLBACK_COLOR } };
        }
    },
    none() {
        return { name: 'none', params: {} };
    },
    toString(value) {
        if (value.name === 'none')
            return 'None';
        if (value.name === 'oneColor')
            return color_1.Color.toHexStyle(value.params.color);
        else
            return `${color_1.Color.toHexStyle(value.params.color1)}/${color_1.Color.toHexStyle(value.params.color2)}`;
    },
    toTuple(value) {
        if (value.name === 'none')
            return [undefined, undefined];
        if (value.name === 'oneColor')
            return [value.params.color, value.params.color];
        else
            return [value.params.color1, value.params.color2];
    },
};
exports.MVSSplitUniformColorThemeParams = {
    value: exports.SplitColorProp.PD(),
};
function MVSSplitUniformColorTheme(ctx, props) {
    const [color1, color2] = exports.SplitColorProp.toTuple(props.value);
    return {
        factory: MVSSplitUniformColorTheme,
        granularity: 'groupInstance',
        color: (location, isSecondary) => isSecondary ? color2 : color1,
        props: props,
        description: 'Gives everything the same, uniform color, optionally split into two colors (when representation supports split coloring, e.g. for carbohydrate symbols, nucleic acid cartoon)',
    };
}
exports.MVSSplitUniformColorThemeProvider = {
    name: 'mvs-split-uniform',
    label: 'MVS Split Uniform',
    category: categories_1.ColorThemeCategory.Misc,
    factory: MVSSplitUniformColorTheme,
    getParams: () => exports.MVSSplitUniformColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.MVSSplitUniformColorThemeParams),
    isApplicable: (ctx) => !!ctx.structure && (0, is_mvs_model_prop_1.isMVSStructure)(ctx.structure),
};
