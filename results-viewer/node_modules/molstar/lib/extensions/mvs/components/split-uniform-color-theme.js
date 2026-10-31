/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Adam Midlik <midlik@gmail.com>
 */
import { ColorThemeCategory } from '../../../mol-theme/color/categories.js';
import { Color } from '../../../mol-util/color/index.js';
import { ColorNames } from '../../../mol-util/color/names.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
import { SplitColor } from '../helpers/utils.js';
import { isMVSStructure } from './is-mvs-model-prop.js';
/** Return parameter definition for `SplitColorProp` */
function PDSplitColor(info) {
    return PD.MappedStatic('oneColor', {
        oneColor: PD.Group({
            color: PD.Color(ColorNames.white, { label: ' ' }),
        }, { isFlat: true }),
        splitColor: PD.Group({
            color1: PD.Color(ColorNames.white, { label: '1' }),
            color2: PD.Color(ColorNames.white, { label: '2' }),
        }, { isFlat: true }),
    }, info);
}
/** Return parameter definition for `OptionalSplitColorProp` */
function PDOptionalSplitColor(info) {
    return PD.MappedStatic('none', {
        none: PD.EmptyGroup(),
        oneColor: PD.Group({
            color: PD.Color(ColorNames.white, { label: ' ' }),
        }, { isFlat: true }),
        splitColor: PD.Group({
            color1: PD.Color(ColorNames.white, { label: '1' }),
            color2: PD.Color(ColorNames.white, { label: '2' }),
        }, { isFlat: true }),
    }, info);
}
const FALLBACK_COLOR = ColorNames.black;
const _tmpColors = [undefined, undefined];
/** Color parameter which allows regular color or split color (or optionally no color) */
export const SplitColorProp = {
    PD: PDSplitColor,
    PDOptional: PDOptionalSplitColor,
    fromString(colorString) {
        var _a, _b, _c;
        if (colorString == null) {
            return this.none();
        }
        SplitColor.decodeTo(colorString, _tmpColors);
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
            return Color.toHexStyle(value.params.color);
        else
            return `${Color.toHexStyle(value.params.color1)}/${Color.toHexStyle(value.params.color2)}`;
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
export const MVSSplitUniformColorThemeParams = {
    value: SplitColorProp.PD(),
};
export function MVSSplitUniformColorTheme(ctx, props) {
    const [color1, color2] = SplitColorProp.toTuple(props.value);
    return {
        factory: MVSSplitUniformColorTheme,
        granularity: 'groupInstance',
        color: (location, isSecondary) => isSecondary ? color2 : color1,
        props: props,
        description: 'Gives everything the same, uniform color, optionally split into two colors (when representation supports split coloring, e.g. for carbohydrate symbols, nucleic acid cartoon)',
    };
}
export const MVSSplitUniformColorThemeProvider = {
    name: 'mvs-split-uniform',
    label: 'MVS Split Uniform',
    category: ColorThemeCategory.Misc,
    factory: MVSSplitUniformColorTheme,
    getParams: () => MVSSplitUniformColorThemeParams,
    defaultValues: PD.getDefaultValues(MVSSplitUniformColorThemeParams),
    isApplicable: (ctx) => !!ctx.structure && isMVSStructure(ctx.structure),
};
