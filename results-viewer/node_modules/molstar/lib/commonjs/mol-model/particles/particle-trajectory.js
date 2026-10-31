"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ArrayParticleTrajectory = void 0;
class ArrayParticleTrajectory {
    getFrameAtIndex(i) {
        return this.frames[i];
    }
    constructor(frames) {
        this.frames = frames;
        this.frameCount = frames.length;
        this.representative = frames[0];
    }
}
exports.ArrayParticleTrajectory = ArrayParticleTrajectory;
