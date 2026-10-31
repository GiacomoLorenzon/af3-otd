"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MultiSampleHelper = exports.MultiSamplePass = exports.MultiSampleParams = void 0;
const util_1 = require("../../mol-gl/compute/util.js");
const schema_1 = require("../../mol-gl/renderable/schema.js");
const mol_util_1 = require("../../mol-util/index.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const shader_code_1 = require("../../mol-gl/shader-code.js");
const render_item_1 = require("../../mol-gl/webgl/render-item.js");
const renderable_1 = require("../../mol-gl/renderable.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const quad_vert_1 = require("../../mol-gl/shader/quad.vert.js");
const compose_frag_1 = require("../../mol-gl/shader/compose.frag.js");
const debug_1 = require("../../mol-util/debug.js");
const jitter_1 = require("./jitter.js");
const stereo_1 = require("../camera/stereo.js");
const ComposeSchema = {
    ...util_1.QuadSchema,
    tColor: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'nearest'),
    uTexSize: (0, schema_1.UniformSpec)('v2'),
    uWeight: (0, schema_1.UniformSpec)('f'),
};
const ComposeShaderCode = (0, shader_code_1.ShaderCode)('compose', quad_vert_1.quad_vert, compose_frag_1.compose_frag);
function getComposeRenderable(ctx, colorTexture) {
    const values = {
        ...util_1.QuadValues,
        tColor: mol_util_1.ValueCell.create(colorTexture),
        uTexSize: mol_util_1.ValueCell.create(linear_algebra_1.Vec2.create(colorTexture.getWidth(), colorTexture.getHeight())),
        uWeight: mol_util_1.ValueCell.create(1.0),
    };
    const schema = { ...ComposeSchema };
    const renderItem = (0, render_item_1.createComputeRenderItem)(ctx, 'triangles', ComposeShaderCode, schema, values);
    return (0, renderable_1.createComputeRenderable)(renderItem, values);
}
exports.MultiSampleParams = {
    mode: param_definition_1.ParamDefinition.Select('temporal', [['off', 'Off'], ['on', 'On'], ['temporal', 'Temporal']]),
    sampleLevel: param_definition_1.ParamDefinition.Numeric(2, { min: 0, max: 5, step: 1 }, { description: 'Take level^2 samples.' }),
    reduceFlicker: param_definition_1.ParamDefinition.Boolean(true, { description: 'Reduce flicker in "temporal" mode when marking is disabled (i.e. drawn as part of the scene).' }),
    reuseOcclusion: param_definition_1.ParamDefinition.Boolean(true, { description: 'Reuse occlusion data. It is faster but has some artefacts.' }),
};
/** A stereo view can't be marked from a single camera, there marking stays part of the sample rendering. */
function isSeparateMarking(camera) {
    return !stereo_1.StereoCamera.is(camera);
}
class MultiSamplePass {
    static isEnabled(props) {
        return props.mode !== 'off';
    }
    constructor(webgl, drawPass) {
        this.webgl = webgl;
        this.drawPass = drawPass;
        const { colorBufferFloat, textureFloat, colorBufferHalfFloat, textureHalfFloat } = webgl.extensions;
        const width = drawPass.colorTarget.getWidth();
        const height = drawPass.colorTarget.getHeight();
        this.colorTarget = webgl.createRenderTarget(width, height, 'none');
        const type = colorBufferHalfFloat && textureHalfFloat ? 'fp16' :
            colorBufferFloat && textureFloat ? 'float32' : 'uint8';
        this.composeTarget = webgl.createRenderTarget(width, height, 'none', type);
        this.holdTarget = webgl.createRenderTarget(width, height, 'none');
        this.compose = getComposeRenderable(webgl, drawPass.colorTarget.texture);
    }
    getByteCount() {
        return this.colorTarget.getByteCount() + this.composeTarget.getByteCount() + this.holdTarget.getByteCount();
    }
    syncSize() {
        const width = this.drawPass.colorTarget.getWidth();
        const height = this.drawPass.colorTarget.getHeight();
        const [w, h] = this.compose.values.uTexSize.ref.value;
        if (width !== w || height !== h) {
            this.colorTarget.setSize(width, height);
            this.composeTarget.setSize(width, height);
            this.holdTarget.setSize(width, height);
            mol_util_1.ValueCell.update(this.compose.values.uTexSize, linear_algebra_1.Vec2.set(this.compose.values.uTexSize.ref.value, width, height));
        }
    }
    render(sampleIndex, ctx, props, toDrawingBuffer, forceOn) {
        if (props.multiSample.mode === 'temporal' && !forceOn) {
            return this.renderTemporalMultiSample(sampleIndex, ctx, props, toDrawingBuffer);
        }
        else {
            this.renderMultiSample(ctx, props, toDrawingBuffer);
            return -2;
        }
    }
    renderMultiSample(ctx, props, toDrawingBuffer) {
        const { camera } = ctx;
        const { compose, composeTarget, drawPass, webgl } = this;
        const { gl, state } = webgl;
        if (debug_1.isTimingMode)
            webgl.timer.mark('MultiSamplePass.renderMultiSample');
        // based on the Multisample Anti-Aliasing Render Pass
        // contributed to three.js by bhouston / http://clara.io/
        //
        // This manual approach to MSAA re-renders the scene once for
        // each sample with camera jitter and accumulates the results.
        const offsetList = (0, jitter_1.getJitterOffsets)(props.multiSample.sampleLevel);
        const { x, y, width, height } = camera.viewport;
        const baseSampleWeight = 1.0 / offsetList.length;
        const roundingRange = 1 / 32;
        mol_util_1.ValueCell.update(compose.values.tColor, drawPass.getColorTarget(props.postprocessing).texture);
        compose.update();
        // render the scene multiple times, each slightly jitter offset
        // from the last and accumulate the results.
        for (let i = 0; i < offsetList.length; ++i) {
            const offset = offsetList[i];
            (0, jitter_1.setJitter)(camera, offset);
            // the theory is that equal weights for each sample lead to an accumulation of rounding
            // errors. The following equation varies the sampleWeight per sample so that it is uniformly
            // distributed across a range of values whose rounding errors cancel each other out.
            const uniformCenteredDistribution = -0.5 + (i + 0.5) / offsetList.length;
            const sampleWeight = baseSampleWeight + roundingRange * uniformCenteredDistribution;
            mol_util_1.ValueCell.update(compose.values.uWeight, sampleWeight);
            // render scene
            if (i === 0 || !props.multiSample.reuseOcclusion) {
                drawPass.postprocessing.setOcclusionOffset(0, 0);
            }
            else {
                drawPass.postprocessing.setOcclusionOffset(offset[0] / width, offset[1] / height);
            }
            drawPass.render(ctx, props, false, isSeparateMarking(camera));
            // compose rendered scene with compose target
            composeTarget.bind();
            state.enable(gl.BLEND);
            state.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
            state.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
            state.disable(gl.DEPTH_TEST);
            state.depthMask(false);
            state.viewport(x, y, width, height);
            state.scissor(x, y, width, height);
            if (i === 0) {
                state.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
            compose.render();
        }
        drawPass.postprocessing.setOcclusionOffset(0, 0);
        mol_util_1.ValueCell.update(compose.values.uWeight, 1.0);
        mol_util_1.ValueCell.update(compose.values.tColor, composeTarget.texture);
        compose.update();
        this.colorTarget.bind();
        state.viewport(x, y, width, height);
        state.scissor(x, y, width, height);
        state.disable(gl.BLEND);
        compose.render();
        (0, jitter_1.clearJitter)(camera);
        this.drawPass.marking.present(ctx, props, { base: this.colorTarget, toDrawingBuffer, offsets: offsetList, restart: true, samples: offsetList.length, shading: drawPass.getMarkingShading(props.postprocessing) });
        if (debug_1.isTimingMode)
            webgl.timer.markEnd('MultiSamplePass.renderMultiSample');
    }
    renderTemporalMultiSample(sampleIndex, ctx, props, toDrawingBuffer) {
        const { camera } = ctx;
        const { compose, composeTarget, holdTarget, drawPass, webgl } = this;
        const { gl, state } = webgl;
        if (debug_1.isTimingMode)
            webgl.timer.mark('MultiSamplePass.renderTemporalMultiSample');
        // based on the Multisample Anti-Aliasing Render Pass
        // contributed to three.js by bhouston / http://clara.io/
        //
        // This manual approach to MSAA re-renders the scene once for
        // each sample with camera jitter and accumulates the results.
        const offsetList = (0, jitter_1.getJitterOffsets)(props.multiSample.sampleLevel);
        if (sampleIndex === -2 || sampleIndex >= offsetList.length)
            return -2;
        const { x, y, width, height } = camera.viewport;
        const sampleWeight = 1.0 / offsetList.length;
        const samplesPerFrame = (0, jitter_1.getTemporalSamplesPerFrame)(props.multiSample.sampleLevel);
        // the unjittered first frame is also the one rendered while the camera moves
        const firstFrame = sampleIndex === -1;
        if (firstFrame) {
            drawPass.render(ctx, props, false, isSeparateMarking(camera));
            mol_util_1.ValueCell.update(compose.values.uWeight, 1.0);
            mol_util_1.ValueCell.update(compose.values.tColor, drawPass.getColorTarget(props.postprocessing).texture);
            compose.update();
            holdTarget.bind();
            state.disable(gl.BLEND);
            state.disable(gl.DEPTH_TEST);
            state.depthMask(false);
            state.viewport(x, y, width, height);
            state.scissor(x, y, width, height);
            compose.render();
            sampleIndex += 1;
        }
        else {
            mol_util_1.ValueCell.update(compose.values.tColor, drawPass.getColorTarget(props.postprocessing).texture);
            mol_util_1.ValueCell.update(compose.values.uWeight, sampleWeight);
            compose.update();
            // render the scene multiple times, each slightly jitter offset
            // from the last and accumulate the results.
            for (let i = 0; i < samplesPerFrame; ++i) {
                const offset = offsetList[sampleIndex];
                (0, jitter_1.setJitter)(camera, offset);
                // render scene
                if (sampleIndex === 0 || !props.multiSample.reuseOcclusion) {
                    drawPass.postprocessing.setOcclusionOffset(0, 0);
                }
                else {
                    drawPass.postprocessing.setOcclusionOffset(offset[0] / width, offset[1] / height);
                }
                drawPass.render(ctx, props, false, isSeparateMarking(camera));
                // compose rendered scene with compose target
                composeTarget.bind();
                state.enable(gl.BLEND);
                state.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
                state.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
                state.disable(gl.DEPTH_TEST);
                state.depthMask(false);
                state.viewport(x, y, width, height);
                state.scissor(x, y, width, height);
                if (sampleIndex === 0) {
                    state.clearColor(0, 0, 0, 0);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                }
                compose.render();
                sampleIndex += 1;
                if (sampleIndex >= offsetList.length)
                    break;
            }
        }
        drawPass.postprocessing.setOcclusionOffset(0, 0);
        this.colorTarget.bind();
        state.viewport(x, y, width, height);
        state.scissor(x, y, width, height);
        const accumulationWeight = sampleIndex * sampleWeight;
        if (accumulationWeight > 0) {
            mol_util_1.ValueCell.update(compose.values.uWeight, 1.0);
            mol_util_1.ValueCell.update(compose.values.tColor, composeTarget.texture);
            compose.update();
            state.disable(gl.BLEND);
            compose.render();
        }
        if (accumulationWeight < 1.0) {
            mol_util_1.ValueCell.update(compose.values.uWeight, 1.0 - accumulationWeight);
            mol_util_1.ValueCell.update(compose.values.tColor, holdTarget.texture);
            compose.update();
            if (accumulationWeight === 0)
                state.disable(gl.BLEND);
            else
                state.enable(gl.BLEND);
            compose.render();
        }
        (0, jitter_1.clearJitter)(camera);
        this.drawPass.marking.present(ctx, props, { base: this.colorTarget, toDrawingBuffer, offsets: offsetList, restart: firstFrame, samples: firstFrame ? 1 : samplesPerFrame, shading: drawPass.getMarkingShading(props.postprocessing) });
        if (debug_1.isTimingMode)
            webgl.timer.markEnd('MultiSamplePass.renderTemporalMultiSample');
        return sampleIndex >= offsetList.length ? -2 : sampleIndex;
    }
}
exports.MultiSamplePass = MultiSamplePass;
class MultiSampleHelper {
    update(changed, props) {
        if (changed)
            this.sampleIndex = -1;
        return props.mode === 'temporal' ? this.sampleIndex !== -2 : false;
    }
    /** Return `true` while more samples are needed */
    render(ctx, props, toDrawingBuffer, forceOn) {
        this.sampleIndex = this.multiSamplePass.render(this.sampleIndex, ctx, props, toDrawingBuffer, !!forceOn);
        return this.sampleIndex < 0;
    }
    constructor(multiSamplePass) {
        this.multiSamplePass = multiSamplePass;
        this.sampleIndex = -2;
    }
}
exports.MultiSampleHelper = MultiSampleHelper;
