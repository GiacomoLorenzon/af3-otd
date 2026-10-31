/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { ColorTheme } from '../../../mol-theme/color.js';
import { ThemeDataContext } from '../../../mol-theme/theme.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
export declare const BodyLabelColorThemeParams: {
    unassignedColor: PD.Color;
    /** Mirrors `LabelStore.version`; bumping it forces a color update after labels change. */
    version: PD.Numeric;
};
export type BodyLabelColorThemeParams = typeof BodyLabelColorThemeParams;
export declare function BodyLabelColorTheme(ctx: ThemeDataContext, props: PD.Values<BodyLabelColorThemeParams>): ColorTheme<BodyLabelColorThemeParams>;
export declare const BodyLabelColorThemeProvider: ColorTheme.Provider<BodyLabelColorThemeParams, 'body-label'>;
