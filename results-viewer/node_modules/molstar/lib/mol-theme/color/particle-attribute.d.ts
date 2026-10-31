/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import type { ColorTheme } from '../color.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ThemeDataContext } from '../../mol-theme/theme.js';
export declare const ParticleAttributeColorThemeParams: {
    attribute: PD.Select<string>;
    domain: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "auto"> | PD.NamedParams<[number, number], "custom">>;
    list: PD.ColorList;
};
export type ParticleAttributeColorThemeParams = typeof ParticleAttributeColorThemeParams;
export declare function getParticleAttributeColorThemeParams(ctx: ThemeDataContext): {
    attribute: PD.Select<string>;
    domain: PD.Mapped<PD.NamedParams<PD.Normalize<unknown>, "auto"> | PD.NamedParams<[number, number], "custom">>;
    list: PD.ColorList;
};
export declare function ParticleAttributeColorTheme(ctx: ThemeDataContext, props: PD.Values<ParticleAttributeColorThemeParams>): ColorTheme<ParticleAttributeColorThemeParams>;
export declare const ParticleAttributeColorThemeProvider: ColorTheme.Provider<ParticleAttributeColorThemeParams, 'particle-attribute'>;
