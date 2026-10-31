"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 *
 * Simularium trajectory file format (Allen Institute for Cell Science).
 * https://github.com/simularium/simulariumio
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimulariumVisType = exports.SimulariumMinValuesPerAgent = exports.SimulariumAgentBuffer = void 0;
/** Float offsets of the fixed fields within a single agent in `SimulariumFrame.data`. */
exports.SimulariumAgentBuffer = {
    VIS_TYPE: 0,
    INSTANCE_ID: 1,
    TYPE_ID: 2,
    POS_X: 3,
    POS_Y: 4,
    POS_Z: 5,
    ROT_X: 6,
    ROT_Y: 7,
    ROT_Z: 8,
    /** Collision radius. */
    RADIUS: 9,
    /** Number of subpoint floats that follow the fixed fields. */
    N_SUBPOINTS: 10,
};
/** Number of fixed floats per agent before the variable-length subpoints. */
exports.SimulariumMinValuesPerAgent = 11;
/** Values of the agent `visType` field. */
exports.SimulariumVisType = {
    DEFAULT: 1000,
    FIBER: 1001,
};
