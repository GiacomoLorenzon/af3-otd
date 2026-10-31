"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnimateModelIndex = void 0;
const objects_1 = require("../../objects.js");
const transforms_1 = require("../../transforms.js");
const trajectory_1 = require("../trajectory.js");
exports.AnimateModelIndex = (0, trajectory_1.createTrajectoryAnimation)({
    name: 'built-in.animate-model-index',
    display: { name: 'Animate Trajectory' },
    transformer: transforms_1.StateTransforms.Model.ModelFromTrajectory,
    trajectoryType: objects_1.PluginStateObject.Molecule.Trajectory,
    noTrajectoryReason: 'No trajectory to animate',
    getFrameCount: data => data.frameCount,
    getFrameIndex: params => params.modelIndex,
    setFrameIndex: modelIndex => ({ modelIndex })
});
