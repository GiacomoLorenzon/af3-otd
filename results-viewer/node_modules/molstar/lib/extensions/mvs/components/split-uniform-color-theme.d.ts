/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Adam Midlik <midlik@gmail.com>
 */
import type { ColorTheme } from '../../../mol-theme/color.js';
import type { ThemeDataContext } from '../../../mol-theme/theme.js';
import { Color } from '../../../mol-util/color/index.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
/** Return parameter definition for `SplitColorProp` */
declare function PDSplitColor(info?: PD.Info): PD.Mapped<PD.NamedParams<PD.Normalize<{
    color: Color;
}>, "oneColor"> | PD.NamedParams<PD.Normalize<{
    color1: Color;
    color2: Color;
}>, "splitColor">>;
/** Return parameter definition for `OptionalSplitColorProp` */
declare function PDOptionalSplitColor(info?: PD.Info): PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "none"> | PD.NamedParams<PD.Normalize<{
    color: Color;
}>, "oneColor"> | PD.NamedParams<PD.Normalize<{
    color1: Color;
    color2: Color;
}>, "splitColor">>;
export type SplitColorProp = PD.Values<{
    x: ReturnType<typeof PDSplitColor>;
}>['x'];
export type OptionalSplitColorProp = PD.Values<{
    x: ReturnType<typeof PDOptionalSplitColor>;
}>['x'];
type NoneSplitColorProp = Exclude<OptionalSplitColorProp, SplitColorProp>;
type ColorTuple<T extends OptionalSplitColorProp> = T extends SplitColorProp ? [Color, Color] : [undefined, undefined];
/** Color parameter which allows regular color or split color (or optionally no color) */
export declare const SplitColorProp: {
    PD: typeof PDSplitColor;
    PDOptional: typeof PDOptionalSplitColor;
    fromString<T extends string | null>(colorString: T): T extends string ? SplitColorProp : NoneSplitColorProp;
    none(): NoneSplitColorProp;
    toString(value: OptionalSplitColorProp): string;
    toTuple<T extends OptionalSplitColorProp>(value: T): ColorTuple<T>;
};
export declare const MVSSplitUniformColorThemeParams: {
    value: PD.Mapped<PD.NamedParams<PD.Normalize<{
        color: Color;
    }>, "oneColor"> | PD.NamedParams<PD.Normalize<{
        color1: Color;
        color2: Color;
    }>, "splitColor">>;
};
export type MVSSplitUniformColorThemeParams = typeof MVSSplitUniformColorThemeParams;
export type MVSSplitUniformColorThemeProps = PD.Values<MVSSplitUniformColorThemeParams>;
export declare function MVSSplitUniformColorTheme(ctx: ThemeDataContext, props: PD.Values<MVSSplitUniformColorThemeParams>): ColorTheme<MVSSplitUniformColorThemeParams>;
export declare const MVSSplitUniformColorThemeProvider: ColorTheme.Provider<MVSSplitUniformColorThemeParams, 'mvs-split-uniform'>;
export {};
