"use strict";
/**
 * Copyright (c) 2018-2026 Mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CameraTransitionManager = void 0;
const easing_1 = require("../../mol-math/easing.js");
const camera_1 = require("../camera.js");
const transition_functions_1 = require("./transition-functions.js");
class CameraTransitionManager {
    get source() { return this._source; }
    get target() { return this._target; }
    apply(to, durationMs = 0, transition, options) {
        if (!this.inTransition || durationMs > 0) {
            camera_1.Camera.copySnapshot(this._source, this.camera.state);
        }
        if (!this.inTransition) {
            camera_1.Camera.copySnapshot(this._target, this.camera.state);
        }
        camera_1.Camera.copySnapshot(this._target, to);
        if (this._target.radius > this._target.radiusMax) {
            this._target.radius = this._target.radiusMax;
        }
        if (this._target.radius < 0.01)
            this._target.radius = 0.01;
        if (this._target.radiusMax < 0.01)
            this._target.radiusMax = 0.01;
        if (!this.inTransition && durationMs <= 0 || (typeof to.mode !== 'undefined' && to.mode !== this.camera.state.mode)) {
            this.finish(this._target);
            return;
        }
        this.inTransition = true;
        if (!this.inTransition || durationMs > 0) {
            this.start = this.t;
            this.durationMs = durationMs;
            this.func = transition || CameraTransitionManager.defaultTransition;
            this._options = options;
        }
    }
    tick(t) {
        this.t = t;
        this.update();
    }
    finish(to) {
        camera_1.Camera.copySnapshot(this.camera.state, to);
        this.inTransition = false;
    }
    update() {
        if (!this.inTransition)
            return;
        const normalized = Math.min((this.t - this.start) / this.durationMs, 1);
        if (normalized === 1) {
            this.finish(this._target);
            return;
        }
        this.func(this._current, normalized, this._source, this._target, this._options);
        camera_1.Camera.copySnapshot(this.camera.state, this._current);
    }
    constructor(camera) {
        this.camera = camera;
        this.t = 0;
        this.func = CameraTransitionManager.defaultTransition;
        this.start = 0;
        this.inTransition = false;
        this.durationMs = 0;
        this._source = camera_1.Camera.createDefaultSnapshot();
        this._target = camera_1.Camera.createDefaultSnapshot();
        this._options = void 0;
        this._current = camera_1.Camera.createDefaultSnapshot();
    }
}
exports.CameraTransitionManager = CameraTransitionManager;
(function (CameraTransitionManager) {
    let _tempSource = undefined;
    let _tempTarget = undefined;
    function defaultTransition(out, t_, source_, target_, options) {
        var _a, _b;
        let sourcePartial = source_;
        let targetPartial = target_;
        let tStart = 0;
        let tEnd = 1;
        let easingKind = options === null || options === void 0 ? void 0 : options.easing;
        let trajectoryKind = options === null || options === void 0 ? void 0 : options.trajectory;
        const keyframes = options === null || options === void 0 ? void 0 : options.keyframes;
        if (keyframes && keyframes.length > 0) {
            for (let i = 0; i < keyframes.length; i++) {
                const keyframe = keyframes[i];
                if (t_ >= keyframe.t) {
                    sourcePartial = keyframe.snapshot;
                    tStart = keyframe.t;
                    break;
                }
            }
            for (let i = 0; i < keyframes.length; i++) {
                const keyframe = keyframes[i];
                if (keyframe.t >= t_) {
                    targetPartial = keyframe.snapshot;
                    tEnd = keyframe.t;
                    easingKind = (_a = keyframe.easing) !== null && _a !== void 0 ? _a : easingKind;
                    trajectoryKind = (_b = keyframe.trajectory) !== null && _b !== void 0 ? _b : trajectoryKind;
                    break;
                }
            }
        }
        const easing = (0, easing_1.getEasingFn)(easingKind);
        const t = easing((t_ - tStart) / (tEnd - tStart));
        if (!_tempSource)
            _tempSource = camera_1.Camera.createDefaultSnapshot();
        if (!_tempTarget)
            _tempTarget = camera_1.Camera.createDefaultSnapshot();
        camera_1.Camera.copySnapshot(_tempSource, source_);
        camera_1.Camera.copySnapshot(_tempSource, sourcePartial);
        camera_1.Camera.copySnapshot(_tempTarget, target_);
        camera_1.Camera.copySnapshot(_tempTarget, targetPartial);
        const transition = (0, transition_functions_1.getTransitionFn)(trajectoryKind);
        transition(out, t, _tempSource, _tempTarget);
    }
    CameraTransitionManager.defaultTransition = defaultTransition;
})(CameraTransitionManager || (exports.CameraTransitionManager = CameraTransitionManager = {}));
