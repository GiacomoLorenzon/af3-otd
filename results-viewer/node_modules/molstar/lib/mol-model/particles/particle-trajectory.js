/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
export class ArrayParticleTrajectory {
    getFrameAtIndex(i) {
        return this.frames[i];
    }
    constructor(frames) {
        this.frames = frames;
        this.frameCount = frames.length;
        this.representative = frames[0];
    }
}
