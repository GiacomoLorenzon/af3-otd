"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnimateParticleTrajectory = void 0;
const objects_1 = require("../../objects.js");
const transforms_1 = require("../../transforms.js");
const trajectory_1 = require("../trajectory.js");
exports.AnimateParticleTrajectory = (0, trajectory_1.createTrajectoryAnimation)({
    name: 'built-in.animate-particle-trajectory',
    display: { name: 'Animate Particle Trajectory' },
    transformer: transforms_1.StateTransforms.Particles.ParticleListFromTrajectory,
    trajectoryType: objects_1.PluginStateObject.Particle.Trajectory,
    noTrajectoryReason: 'No particle trajectory to animate',
    getFrameCount: data => data.frameCount,
    getFrameIndex: params => params.frameIndex,
    setFrameIndex: frameIndex => ({ frameIndex })
});
