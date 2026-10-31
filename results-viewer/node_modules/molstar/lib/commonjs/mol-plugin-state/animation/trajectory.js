"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TrajectoryAnimationParams = void 0;
exports.createTrajectoryAnimation = createTrajectoryAnimation;
const commands_1 = require("../../mol-plugin/commands.js");
const mol_state_1 = require("../../mol-state/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const model_1 = require("./model.js");
exports.TrajectoryAnimationParams = {
    mode: param_definition_1.ParamDefinition.MappedStatic('loop', {
        palindrome: param_definition_1.ParamDefinition.Group({}),
        loop: param_definition_1.ParamDefinition.Group({ direction: param_definition_1.ParamDefinition.Select('forward', [['forward', 'Forward'], ['backward', 'Backward']]) }),
        once: param_definition_1.ParamDefinition.Group({ direction: param_definition_1.ParamDefinition.Select('forward', [['forward', 'Forward'], ['backward', 'Backward']]) }, { isFlat: true })
    }, { options: [['palindrome', 'Palindrome'], ['loop', 'Loop'], ['once', 'Once']] }),
    duration: param_definition_1.ParamDefinition.MappedStatic('fixed', {
        fixed: param_definition_1.ParamDefinition.Group({
            durationInS: param_definition_1.ParamDefinition.Numeric(5, { min: 1, max: 120, step: 0.1 }, { description: 'Duration in seconds' })
        }, { isFlat: true }),
        computed: param_definition_1.ParamDefinition.Group({
            targetFps: param_definition_1.ParamDefinition.Numeric(30, { min: 5, max: 250, step: 1 }, { label: 'Target FPS' })
        }, { isFlat: true }),
        sequential: param_definition_1.ParamDefinition.Group({
            maxFps: param_definition_1.ParamDefinition.Numeric(30, { min: 5, max: 60, step: 1 })
        }, { isFlat: true })
    })
};
/**
 * Creates an animation that steps through the frames of one or more trajectories
 * (e.g. structure models or particle lists) according to the shared
 * `TrajectoryAnimationParams` (mode + duration).
 */
function createTrajectoryAnimation(options) {
    const { transformer, trajectoryType, noTrajectoryReason, getFrameCount, getFrameIndex, setFrameIndex } = options;
    return model_1.PluginStateAnimation.create({
        name: options.name,
        display: options.display,
        isExportable: true,
        params: () => exports.TrajectoryAnimationParams,
        canApply(ctx) {
            const state = ctx.state.data;
            const cells = state.select(mol_state_1.StateSelection.Generators.ofTransformer(transformer));
            for (const c of cells) {
                const parent = mol_state_1.StateSelection.findAncestorOfType(state.tree, state.cells, c.transform.ref, trajectoryType);
                if (parent && parent.obj && getFrameCount(parent.obj.data) > 1)
                    return { canApply: true };
            }
            return { canApply: false, reason: noTrajectoryReason };
        },
        getDuration: (p, ctx) => {
            var _a;
            if (((_a = p.duration) === null || _a === void 0 ? void 0 : _a.name) === 'fixed') {
                return { kind: 'fixed', durationMs: p.duration.params.durationInS * 1000 };
            }
            else if (p.duration.name === 'computed') {
                const state = ctx.state.data;
                const cells = state.select(mol_state_1.StateSelection.Generators.ofTransformer(transformer));
                let maxDuration = 0;
                for (const c of cells) {
                    const parent = mol_state_1.StateSelection.findAncestorOfType(state.tree, state.cells, c.transform.ref, trajectoryType);
                    if (!parent || !parent.obj)
                        continue;
                    const frameCount = getFrameCount(parent.obj.data);
                    maxDuration = Math.max(Math.ceil(1000 * frameCount / p.duration.params.targetFps), maxDuration);
                }
                return { kind: 'fixed', durationMs: maxDuration };
            }
            return { kind: 'unknown' };
        },
        initialState: () => ({}),
        async apply(animState, t, ctx) {
            // limit fps
            if (ctx.params.duration.name === 'sequential' && t.current > 0 && t.current - t.lastApplied < 1000 / ctx.params.duration.params.maxFps) {
                return { kind: 'skip' };
            }
            const state = ctx.plugin.state.data;
            const cells = state.select(mol_state_1.StateSelection.Generators.ofTransformer(transformer));
            if (cells.length === 0) {
                // nothing more to do here
                return { kind: 'finished' };
            }
            const update = state.build();
            const params = ctx.params;
            const palindromeDirections = animState.palindromeDirections || {};
            let isEnd = false, allSingles = true;
            for (const c of cells) {
                const parent = mol_state_1.StateSelection.findAncestorOfType(state.tree, state.cells, c.transform.ref, trajectoryType);
                if (!parent || !parent.obj)
                    continue;
                const len = getFrameCount(parent.obj.data);
                if (len <= 1)
                    continue;
                update.to(c).update(old => {
                    if (len === 1)
                        return old;
                    allSingles = false;
                    const currentIndex = getFrameIndex(old);
                    if (params.duration.name === 'sequential') {
                        let dir = 1;
                        if (params.mode.name === 'once') {
                            dir = params.mode.params.direction === 'backward' ? -1 : 1;
                            // if we are at start or end already, do nothing.
                            if ((dir === -1 && currentIndex === 0) || (dir === 1 && currentIndex === len - 1)) {
                                isEnd = true;
                                return old;
                            }
                        }
                        else if (params.mode.name === 'palindrome') {
                            if (currentIndex === 0)
                                dir = 1;
                            else if (currentIndex === len - 1)
                                dir = -1;
                            else
                                dir = palindromeDirections[c.transform.ref] || 1;
                        }
                        palindromeDirections[c.transform.ref] = dir;
                        let frameIndex = (currentIndex + dir) % len;
                        if (frameIndex < 0)
                            frameIndex += len;
                        isEnd = isEnd || (dir === -1 && frameIndex === 0) || (dir === 1 && frameIndex === len - 1);
                        return { ...old, ...setFrameIndex(frameIndex) };
                    }
                    else {
                        const durationInMs = params.duration.name === 'fixed'
                            ? params.duration.params.durationInS * 1000
                            : Math.ceil(1000 * len / params.duration.params.targetFps);
                        if (params.mode.name === 'once' && t.current >= durationInMs) {
                            isEnd = true;
                            return { ...old, ...setFrameIndex(len - 1) };
                        }
                        let phase = (t.current % durationInMs) / durationInMs;
                        if (params.mode.name === 'loop') {
                            if (params.mode.params.direction === 'backward') {
                                phase = 1 - phase;
                            }
                        }
                        if (params.mode.name === 'palindrome') {
                            phase = 2 * phase;
                            if (phase > 1)
                                phase = 2 - phase;
                        }
                        const frameIndex = Math.min(Math.floor(len * phase), len - 1);
                        return { ...old, ...setFrameIndex(frameIndex) };
                    }
                });
            }
            if (!allSingles) {
                await commands_1.PluginCommands.State.Update(ctx.plugin, { state, tree: update, options: { doNotLogTiming: true } });
            }
            if (allSingles || (params.mode.name === 'once' && isEnd))
                return { kind: 'finished' };
            if (params.mode.name === 'palindrome')
                return { kind: 'next', state: { palindromeDirections } };
            return { kind: 'next', state: {} };
        }
    });
}
