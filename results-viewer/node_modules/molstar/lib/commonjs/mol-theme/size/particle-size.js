"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleSizeThemeProvider = exports.ParticleSizeThemeParams = void 0;
exports.getParticleSizeThemeParams = getParticleSizeThemeParams;
exports.ParticleSizeTheme = ParticleSizeTheme;
const particle_list_1 = require("../../mol-model/particles/particle-list.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const Description = `Assigns a size based on the per-particle bounding sphere radius stored in the particle list. Falls back to a uniform default size when no radius data is available.`;
exports.ParticleSizeThemeParams = {
    scale: param_definition_1.ParamDefinition.Numeric(1.0, { min: 0, max: 100, step: 0.1 }),
    defaultSize: param_definition_1.ParamDefinition.Numeric(1.0, { min: 0, max: 1000, step: 0.1 }),
};
function getParticleSizeThemeParams(ctx) {
    return exports.ParticleSizeThemeParams;
}
function ParticleSizeTheme(ctx, props) {
    function size(location) {
        var _a, _b;
        let s = props.defaultSize;
        if (particle_list_1.Particle.isLocation(location)) {
            const { particles, index } = location;
            s = (_b = (_a = particles.radii) === null || _a === void 0 ? void 0 : _a[index]) !== null && _b !== void 0 ? _b : props.defaultSize;
        }
        return s * props.scale;
    }
    return {
        factory: ParticleSizeTheme,
        granularity: 'groupInstance',
        size,
        props,
        description: Description
    };
}
exports.ParticleSizeThemeProvider = {
    name: 'particle-size',
    label: 'Particle Size',
    category: '',
    factory: ParticleSizeTheme,
    getParams: getParticleSizeThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.ParticleSizeThemeParams),
    isApplicable: (ctx) => !!ctx.particles,
};
