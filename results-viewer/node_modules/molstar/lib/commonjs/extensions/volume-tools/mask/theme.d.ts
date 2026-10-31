/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { ColorTheme } from '../../../mol-theme/color.js';
import { ThemeDataContext } from '../../../mol-theme/theme.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
export declare const MaskSelectionColorThemeParams: {
    selectedColor: PD.Color;
    unselectedColor: PD.Color;
    /** Mirrors `SelectionStore.version`; bumping it forces a color update after the selection changes. */
    version: PD.Numeric;
};
export type MaskSelectionColorThemeParams = typeof MaskSelectionColorThemeParams;
export declare function MaskSelectionColorTheme(ctx: ThemeDataContext, props: PD.Values<MaskSelectionColorThemeParams>): ColorTheme<MaskSelectionColorThemeParams>;
export declare const MaskSelectionColorThemeProvider: ColorTheme.Provider<MaskSelectionColorThemeParams, 'mask-selection'>;
