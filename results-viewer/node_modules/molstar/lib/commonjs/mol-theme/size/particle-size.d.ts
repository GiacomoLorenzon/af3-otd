/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import type { SizeTheme } from '../size.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ThemeDataContext } from '../../mol-theme/theme.js';
export declare const ParticleSizeThemeParams: {
    scale: PD.Numeric;
    defaultSize: PD.Numeric;
};
export type ParticleSizeThemeParams = typeof ParticleSizeThemeParams;
export declare function getParticleSizeThemeParams(ctx: ThemeDataContext): {
    scale: PD.Numeric;
    defaultSize: PD.Numeric;
};
export declare function ParticleSizeTheme(ctx: ThemeDataContext, props: PD.Values<ParticleSizeThemeParams>): SizeTheme<ParticleSizeThemeParams>;
export declare const ParticleSizeThemeProvider: SizeTheme.Provider<ParticleSizeThemeParams, 'particle-size'>;
