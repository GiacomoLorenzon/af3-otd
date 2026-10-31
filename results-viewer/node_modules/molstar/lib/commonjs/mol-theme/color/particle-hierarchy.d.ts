/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import type { ColorTheme } from '../color.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ThemeDataContext } from '../../mol-theme/theme.js';
export declare const ParticleHierarchyColorThemeParams: {
    by: PD.Select<"function" | "name">;
    variability: PD.Numeric;
    shift: PD.Numeric;
    compartmentPalette: PD.Mapped<PD.NamedParams<PD.Normalize<{
        compartmentShift: number;
    }>, "auto"> | PD.NamedParams<PD.Normalize<{
        maxCount: number;
        hue: [number, number];
        chroma: [number, number];
        luminance: [number, number];
        sort: "none" | "contrast";
        clusteringStepCount: number;
        minSampleCount: number;
        sampleCountFactor: number;
    }>, "generate"> | PD.NamedParams<PD.Normalize<{
        list: {
            kind: "interpolate" | "set";
            colors: import("../../mol-util/color/color.js").ColorListEntry[];
        };
    }>, "colors">>;
};
export type ParticleHierarchyColorThemeParams = typeof ParticleHierarchyColorThemeParams;
type Props = PD.Values<ParticleHierarchyColorThemeParams>;
export declare function getParticleHierarchyColorThemeParams(ctx: ThemeDataContext): {
    by: PD.Select<"function" | "name">;
    variability: PD.Numeric;
    shift: PD.Numeric;
    compartmentPalette: PD.Mapped<PD.NamedParams<PD.Normalize<{
        compartmentShift: number;
    }>, "auto"> | PD.NamedParams<PD.Normalize<{
        maxCount: number;
        hue: [number, number];
        chroma: [number, number];
        luminance: [number, number];
        sort: "none" | "contrast";
        clusteringStepCount: number;
        minSampleCount: number;
        sampleCountFactor: number;
    }>, "generate"> | PD.NamedParams<PD.Normalize<{
        list: {
            kind: "interpolate" | "set";
            colors: import("../../mol-util/color/color.js").ColorListEntry[];
        };
    }>, "colors">>;
};
export declare function ParticleHierarchyColorTheme(ctx: ThemeDataContext, props: Props): ColorTheme<ParticleHierarchyColorThemeParams>;
export declare const ParticleHierarchyColorThemeProvider: ColorTheme.Provider<ParticleHierarchyColorThemeParams, 'particle-hierarchy'>;
export {};
