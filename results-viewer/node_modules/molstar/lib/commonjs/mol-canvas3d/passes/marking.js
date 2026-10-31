"use strict";
/**
 * Copyright (c) 2021-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MarkingPass = exports.SingleSample = exports.MarkingParams = void 0;
exports.isMaterialColorMarker = isMaterialColorMarker;
const util_1 = require("../../mol-gl/compute/util.js");
const renderable_1 = require("../../mol-gl/renderable.js");
const schema_1 = require("../../mol-gl/renderable/schema.js");
const shader_code_1 = require("../../mol-gl/shader-code.js");
const render_item_1 = require("../../mol-gl/webgl/render-item.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const mol_util_1 = require("../../mol-util/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const quad_vert_1 = require("../../mol-gl/shader/quad.vert.js");
const overlay_frag_1 = require("../../mol-gl/shader/marking/overlay.frag.js");
const color_1 = require("../../mol-util/color/index.js");
const edge_frag_1 = require("../../mol-gl/shader/marking/edge.frag.js");
const dim_frag_1 = require("../../mol-gl/shader/marking/dim.frag.js");
const debug_1 = require("../../mol-util/debug.js");
const postprocessing_1 = require("./postprocessing.js");
const camera_1 = require("../camera.js");
const stereo_1 = require("../camera/stereo.js");
const jitter_1 = require("./jitter.js");
exports.MarkingParams = {
    enabled: param_definition_1.ParamDefinition.Boolean(true),
    highlightEdgeColor: param_definition_1.ParamDefinition.Color(color_1.Color.darken(color_1.Color.fromNormalizedRgb(1.0, 0.4, 0.6), 1.0)),
    selectEdgeColor: param_definition_1.ParamDefinition.Color(color_1.Color.darken(color_1.Color.fromNormalizedRgb(0.2, 1.0, 0.1), 1.0)),
    edgeScale: param_definition_1.ParamDefinition.Numeric(1, { min: 1, max: 3, step: 0.1 }, { description: 'Thickness of the edge.' }),
    highlightEdgeStrength: param_definition_1.ParamDefinition.Numeric(1.0, { min: 0, max: 1, step: 0.1 }),
    selectEdgeStrength: param_definition_1.ParamDefinition.Numeric(1.0, { min: 0, max: 1, step: 0.1 }),
    ghostEdgeStrength: param_definition_1.ParamDefinition.Numeric(0.3, { min: 0, max: 1, step: 0.1 }, { description: 'Opacity of the hidden edges that are covered by other geometry. When set to 1 and not dimming, one less geometry render pass is done, but hidden parts are then also tinted.' }),
    innerEdgeFactor: param_definition_1.ParamDefinition.Numeric(1.5, { min: 0, max: 3, step: 0.1 }, { description: 'Factor to multiply the inner edge color with - for added contrast.' }),
};
exports.SingleSample = [[0, 0]];
/** Whether marked objects are tinted and unmarked ones dimmed in the material color instead of by the marking pass. */
function isMaterialColorMarker(rendererProps, markingProps) {
    return rendererProps.colorMarker && !markingProps.enabled;
}
class MarkingPass {
    static isEnabled(props) {
        return props.enabled;
    }
    static hasMarking(scene, props) {
        return MarkingPass.isEnabled(props.marking) && scene.markerAverage > 0;
    }
    constructor(webgl, width, height) {
        this.webgl = webgl;
        // the mask is antialiased with the same method as the rest of the image, created on first use
        this.antialiasing = null;
        /** coverage of the visible unmarked geometry, created on first use */
        this.dim = null;
        /** jitter offsets the layer is accumulated from */
        this.offsets = exports.SingleSample;
        /** number of offsets the layer holds samples for, 0 if it is not valid */
        this.sampleCount = 0;
        /** image of the last render to the drawing buffer, before marking was blended over it */
        this.base = undefined;
        /** shading of `base` */
        this.baseShading = null;
        const { colorBufferFloat, textureFloat, colorBufferHalfFloat, textureHalfFloat } = webgl.extensions;
        this.depthTarget = webgl.createRenderTarget(width, height, 'depth-stencil', 'uint8', 'nearest');
        // linear so that it can be used as antialiasing input
        this.maskTarget = webgl.createRenderTarget(width, height, 'depth-stencil', 'uint8', 'linear');
        this.edgesTarget = webgl.createRenderTarget(width, height);
        const layerType = colorBufferHalfFloat && textureHalfFloat ? 'fp16' :
            colorBufferFloat && textureFloat ? 'float32' : 'uint8';
        this.layerTarget = webgl.createRenderTarget(width, height, 'none', layerType);
        this.edge = getEdgeRenderable(webgl, this.maskTarget.texture);
        this.overlay = getOverlayRenderable(webgl, this.edgesTarget.texture, this.maskTarget.texture);
        this.composite = (0, util_1.createCopyRenderable)(webgl, this.layerTarget.texture);
    }
    getByteCount() {
        var _a, _b;
        const dimByteCount = this.dim ? this.dim.target.getByteCount() + this.dim.aaTarget.getByteCount() : 0;
        return this.depthTarget.getByteCount() + this.maskTarget.getByteCount() + this.edgesTarget.getByteCount() + this.layerTarget.getByteCount() + ((_b = (_a = this.antialiasing) === null || _a === void 0 ? void 0 : _a.getByteCount()) !== null && _b !== void 0 ? _b : 0) + dimByteCount;
    }
    setEdgeState(viewport) {
        const { gl, state } = this.webgl;
        state.enable(gl.SCISSOR_TEST);
        state.enable(gl.BLEND);
        state.blendFunc(gl.ONE, gl.ONE);
        state.blendEquation(gl.FUNC_ADD);
        state.disable(gl.DEPTH_TEST);
        state.depthMask(false);
        const { x, y, width, height } = viewport;
        state.viewport(x, y, width, height);
        state.scissor(x, y, width, height);
        state.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }
    setViewport(viewport) {
        const { x, y, width, height } = viewport;
        this.webgl.state.viewport(x, y, width, height);
        this.webgl.state.scissor(x, y, width, height);
    }
    setSize(width, height) {
        var _a;
        const w = this.depthTarget.getWidth();
        const h = this.depthTarget.getHeight();
        if (width !== w || height !== h) {
            this.depthTarget.setSize(width, height);
            this.maskTarget.setSize(width, height);
            this.edgesTarget.setSize(width, height);
            this.layerTarget.setSize(width, height);
            (_a = this.antialiasing) === null || _a === void 0 ? void 0 : _a.setSize(width, height);
            if (this.dim) {
                this.dim.target.setSize(width, height);
                this.dim.aaTarget.setSize(width, height);
                mol_util_1.ValueCell.update(this.dim.renderable.values.uTexSizeInv, linear_algebra_1.Vec2.set(this.dim.renderable.values.uTexSizeInv.ref.value, 1 / width, 1 / height));
            }
            this.sampleCount = 0;
            this.invalidate();
            mol_util_1.ValueCell.update(this.edge.values.uTexSizeInv, linear_algebra_1.Vec2.set(this.edge.values.uTexSizeInv.ref.value, 1 / width, 1 / height));
            mol_util_1.ValueCell.update(this.overlay.values.uTexSizeInv, linear_algebra_1.Vec2.set(this.overlay.values.uTexSizeInv.ref.value, 1 / width, 1 / height));
            mol_util_1.ValueCell.update(this.composite.values.uTexSize, linear_algebra_1.Vec2.set(this.composite.values.uTexSize.ref.value, width, height));
        }
    }
    update(props, rendererProps, dim, depthTest, shading, base) {
        const { highlightEdgeColor, selectEdgeColor, edgeScale, innerEdgeFactor, ghostEdgeStrength, highlightEdgeStrength, selectEdgeStrength } = props.marking;
        const { values: edgeValues } = this.edge;
        mol_util_1.ValueCell.updateIfChanged(edgeValues.uEdgeScale, Math.max(1, edgeScale * this.webgl.pixelRatio));
        const { values: overlayValues } = this.overlay;
        mol_util_1.ValueCell.update(overlayValues.uHighlightEdgeColor, color_1.Color.toVec3Normalized(overlayValues.uHighlightEdgeColor.ref.value, highlightEdgeColor));
        mol_util_1.ValueCell.update(overlayValues.uSelectEdgeColor, color_1.Color.toVec3Normalized(overlayValues.uSelectEdgeColor.ref.value, selectEdgeColor));
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uInnerEdgeFactor, innerEdgeFactor);
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uGhostEdgeStrength, ghostEdgeStrength);
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uDepthTest, depthTest);
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uHighlightEdgeStrength, highlightEdgeStrength);
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uSelectEdgeStrength, selectEdgeStrength);
        const { colorMarker, highlightColor, selectColor, highlightStrength, selectStrength, dimColor, dimStrength, backgroundColor } = rendererProps;
        const fill = colorMarker && !isMaterialColorMarker(rendererProps, props.marking);
        mol_util_1.ValueCell.update(overlayValues.uHighlightFillColor, color_1.Color.toVec3Normalized(overlayValues.uHighlightFillColor.ref.value, highlightColor));
        mol_util_1.ValueCell.update(overlayValues.uSelectFillColor, color_1.Color.toVec3Normalized(overlayValues.uSelectFillColor.ref.value, selectColor));
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uHighlightFillStrength, fill ? highlightStrength : 0);
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uSelectFillStrength, fill ? selectStrength : 0);
        mol_util_1.ValueCell.update(overlayValues.uDimColor, color_1.Color.toVec3Normalized(overlayValues.uDimColor.ref.value, dimColor));
        mol_util_1.ValueCell.updateIfChanged(overlayValues.uDimStrength, dim ? dimStrength : 0);
        const occlusionProps = props.postprocessing.occlusion;
        const shaded = dim || (fill && (highlightStrength > 0 || selectStrength > 0));
        const markingShading = !shaded || !shading ? 'off'
            : shading.name === 'traced' ? 'traced'
                : occlusionProps.name === 'on' ? 'ssao' : 'off';
        let needsUpdate = false;
        if (overlayValues.dMarkingShading.ref.value !== markingShading) {
            mol_util_1.ValueCell.update(overlayValues.dMarkingShading, markingShading);
            needsUpdate = true;
        }
        if ((shading === null || shading === void 0 ? void 0 : shading.name) === 'ssao' && overlayValues.tSsaoDepth.ref.value !== shading.ssao) {
            mol_util_1.ValueCell.update(overlayValues.tSsaoDepth, shading.ssao);
            needsUpdate = true;
        }
        if ((shading === null || shading === void 0 ? void 0 : shading.name) === 'traced' && (overlayValues.tBase.ref.value !== base || overlayValues.tShaded.ref.value !== shading.shaded)) {
            mol_util_1.ValueCell.update(overlayValues.tBase, base);
            mol_util_1.ValueCell.update(overlayValues.tShaded, shading.shaded);
            needsUpdate = true;
        }
        if (needsUpdate)
            this.overlay.update();
        if (markingShading === 'ssao' && occlusionProps.name === 'on') {
            mol_util_1.ValueCell.update(overlayValues.uOcclusionColor, color_1.Color.toVec3Normalized(overlayValues.uOcclusionColor.ref.value, occlusionProps.params.color));
        }
        if (markingShading !== 'off') {
            mol_util_1.ValueCell.update(overlayValues.uFogColor, color_1.Color.toVec3Normalized(overlayValues.uFogColor.ref.value, backgroundColor));
            mol_util_1.ValueCell.updateIfChanged(overlayValues.uTransparentBackground, props.transparentBackground);
        }
    }
    /** Forgets the base image, needed when the last render did not go through `present`. */
    invalidate() {
        this.base = undefined;
        this.baseShading = null;
    }
    /** Whether the layer is still missing samples that can be added by `redraw`. */
    get needsMoreSamples() {
        return !!this.base && this.sampleCount > 0 && this.sampleCount < this.offsets.length;
    }
    /**
     * Adds up to `samples` jittered samples to the marking layer (starting over if `restart`)
     * and blends it over `base`, either into the drawing buffer (remembering `base` for redraws)
     * or in place.
     */
    present(ctx, props, options) {
        const { base, toDrawingBuffer, shading } = options;
        const { viewport } = ctx.camera;
        const hasMarking = this.updateLayer(ctx, props, options);
        if (toDrawingBuffer)
            this.copyToDrawingBuffer(base, viewport);
        else if (hasMarking)
            base.bind();
        if (hasMarking)
            this.compositeLayer(viewport);
        if (toDrawingBuffer && !(ctx.camera instanceof stereo_1.StereoCamera)) {
            this.base = base;
            this.baseShading = shading;
        }
        else {
            this.invalidate();
        }
    }
    /**
     * Redraws marking over the image of the last render to the drawing buffer, without
     * re-rendering the scene. Returns false if that image is not available.
     */
    redraw(ctx, props, offsets, restart, samples) {
        if (!this.base)
            return false;
        if (debug_1.isTimingMode)
            this.webgl.timer.mark('MarkingPass.redraw');
        this.present(ctx, props, { base: this.base, toDrawingBuffer: true, offsets, restart, samples, shading: this.baseShading });
        this.webgl.gl.flush();
        if (debug_1.isTimingMode)
            this.webgl.timer.markEnd('MarkingPass.redraw');
        return true;
    }
    /** Returns false if there is no marking. */
    updateLayer(ctx, props, options) {
        const { base, offsets, restart, samples, shading } = options;
        const { renderer, camera, scene, frame } = ctx;
        if (camera instanceof stereo_1.StereoCamera || camera.disabled || !MarkingPass.hasMarking(scene, props)) {
            this.sampleCount = 0;
            return false;
        }
        if (restart || offsets !== this.offsets) {
            this.offsets = offsets;
            this.sampleCount = 0;
        }
        const { colorMarker, dimStrength } = renderer.props;
        // nothing to dim when everything is marked
        const dim = colorMarker && dimStrength > 0 && scene.markerAverage < 1;
        // dimming needs to know where marked objects are visible
        const depthTest = props.marking.ghostEdgeStrength < 1 || dim;
        const end = Math.min(this.sampleCount + samples, offsets.length);
        if (this.sampleCount >= end) {
            // traced shading comes from the base image, which keeps converging; the textures of a single sample are still there
            if ((shading === null || shading === void 0 ? void 0 : shading.name) === 'traced' && offsets.length === 1) {
                this.update(props, renderer.props, dim, depthTest, shading, base.texture);
                this.renderOverlay(ctx.camera.viewport, 1);
            }
            return true;
        }
        if (debug_1.isTimingMode)
            this.webgl.timer.mark('MarkingPass.updateLayer');
        const jitter = offsets.length > 1 && camera instanceof camera_1.Camera;
        const { x, y, width, height } = camera.viewport;
        renderer.setDrawingBufferSize(this.maskTarget.getWidth(), this.maskTarget.getHeight());
        renderer.setPixelRatio(this.webgl.pixelRatio);
        renderer.setViewport(x, y, width, height);
        this.update(props, renderer.props, dim, depthTest, shading, base.texture);
        for (; this.sampleCount < end; ++this.sampleCount) {
            const offset = offsets[this.sampleCount];
            if (jitter)
                (0, jitter_1.setJitter)(camera, offset);
            renderer.update(camera, scene, frame);
            if (depthTest) {
                this.depthTarget.bind();
                renderer.clear(false, true);
                // when everything is marked there is nothing to occlude with, but the cleared depth is still needed
                if (scene.markerAverage !== 1)
                    renderer.renderMarkingDepth(scene.primitives, camera);
            }
            this.maskTarget.bind();
            renderer.clear(false, true);
            renderer.renderMarkingMask(scene.primitives, camera, depthTest ? this.depthTarget.texture : null);
            // the scene SSAO is computed without jitter, see `MultiSamplePass`
            mol_util_1.ValueCell.update(this.overlay.values.uOcclusionOffset, linear_algebra_1.Vec2.set(this.overlay.values.uOcclusionOffset.ref.value, jitter ? offset[0] / width : 0, jitter ? offset[1] / height : 0));
            this.renderSample(camera, props.postprocessing, 1 / (this.sampleCount + 1), dim);
        }
        if (jitter)
            (0, jitter_1.clearJitter)(camera);
        if (debug_1.isTimingMode)
            this.webgl.timer.markEnd('MarkingPass.updateLayer');
        return true;
    }
    getAntialiasing(props) {
        // no sharpening, it would break decoding the coverage from the mask
        if (!props.enabled || props.antialiasing.name === 'off')
            return null;
        if (!this.antialiasing) {
            // linear, as the edge pass samples the mask between texels
            this.antialiasing = new postprocessing_1.AntialiasingPass(this.webgl, this.maskTarget.getWidth(), this.maskTarget.getHeight(), 'linear');
        }
        return this.antialiasing;
    }
    /** Antialiases `input` into `output`, returns the texture to use. */
    antialias(camera, props, input, output) {
        const aa = this.getAntialiasing(props);
        return (aa === null || aa === void 0 ? void 0 : aa.renderAntialiasingOnly(camera, input.texture, output, props)) ? output.texture : input.texture;
    }
    getDim() {
        if (!this.dim) {
            const width = this.maskTarget.getWidth();
            const height = this.maskTarget.getHeight();
            this.dim = {
                // linear so that it can be used as antialiasing input
                target: this.webgl.createRenderTarget(width, height, 'none', 'uint8', 'linear'),
                aaTarget: this.webgl.createRenderTarget(width, height, 'none'),
                renderable: getDimRenderable(this.webgl, this.depthTarget.texture, this.maskTarget.texture),
            };
        }
        return this.dim;
    }
    /** Renders the antialiased coverage of the visible unmarked geometry, from the depth and raw mask of the current sample. */
    renderDim(camera, postprocessingProps) {
        const { gl, state } = this.webgl;
        const { target, aaTarget, renderable } = this.getDim();
        const { values } = renderable;
        mol_util_1.ValueCell.updateIfChanged(values.uIsOrtho, camera.state.mode === 'orthographic' ? 1 : 0);
        mol_util_1.ValueCell.updateIfChanged(values.uNear, camera.near);
        mol_util_1.ValueCell.updateIfChanged(values.uFar, camera.far);
        mol_util_1.ValueCell.updateIfChanged(values.uFogNear, camera.fogNear);
        mol_util_1.ValueCell.updateIfChanged(values.uFogFar, camera.fogFar);
        target.bind();
        this.setViewport(camera.viewport);
        state.enable(gl.SCISSOR_TEST);
        state.disable(gl.BLEND);
        state.disable(gl.DEPTH_TEST);
        state.depthMask(false);
        state.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        renderable.render();
        return this.antialias(camera, postprocessingProps, target, aaTarget);
    }
    /** Blends the marking of the current mask into the layer, with `weight` for the new sample. */
    renderSample(camera, postprocessingProps, weight, dim) {
        if (debug_1.isTimingMode)
            this.webgl.timer.mark('MarkingPass.renderSample');
        const dimTexture = dim ? this.renderDim(camera, postprocessingProps) : this.maskTarget.texture;
        const aa = this.getAntialiasing(postprocessingProps);
        const maskTexture = aa ? this.antialias(camera, postprocessingProps, this.maskTarget, aa.target) : this.maskTarget.texture;
        if (this.edge.values.tMaskTexture.ref.value !== maskTexture) {
            mol_util_1.ValueCell.update(this.edge.values.tMaskTexture, maskTexture);
            this.edge.update();
            mol_util_1.ValueCell.update(this.overlay.values.tMaskTexture, maskTexture);
            this.overlay.update();
        }
        if (this.overlay.values.tDimTexture.ref.value !== dimTexture) {
            mol_util_1.ValueCell.update(this.overlay.values.tDimTexture, dimTexture);
            this.overlay.update();
        }
        const viewport = camera.viewport;
        this.edgesTarget.bind();
        this.setEdgeState(viewport);
        this.edge.render();
        this.renderOverlay(viewport, weight);
        if (debug_1.isTimingMode)
            this.webgl.timer.markEnd('MarkingPass.renderSample');
    }
    /** Blends the overlay of the current sample's textures into the layer, with `weight` for the new sample. */
    renderOverlay(viewport, weight) {
        const { gl, state } = this.webgl;
        this.layerTarget.bind();
        this.setViewport(viewport);
        state.enable(gl.SCISSOR_TEST);
        state.enable(gl.BLEND);
        // running average: the first sample (weight 1) replaces the previous content
        state.blendColor(0, 0, 0, weight);
        state.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        state.blendEquation(gl.FUNC_ADD);
        this.overlay.render();
    }
    /** Blends the layer over the currently bound framebuffer. */
    compositeLayer(viewport) {
        const { gl, state } = this.webgl;
        state.enable(gl.SCISSOR_TEST);
        state.enable(gl.BLEND);
        state.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        state.blendEquation(gl.FUNC_ADD);
        state.disable(gl.DEPTH_TEST);
        state.depthMask(false);
        this.setViewport(viewport);
        this.composite.render();
    }
    copyToDrawingBuffer(src, viewport) {
        const { gl, state } = this.webgl;
        const copy = (0, util_1.getSharedCopyRenderable)(this.webgl, src.texture);
        this.webgl.bindDrawingBuffer();
        state.enable(gl.SCISSOR_TEST);
        state.disable(gl.BLEND);
        state.disable(gl.DEPTH_TEST);
        state.depthMask(false);
        this.setViewport(viewport);
        copy.render();
    }
}
exports.MarkingPass = MarkingPass;
//
const EdgeSchema = {
    ...util_1.QuadSchema,
    tMaskTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    uTexSizeInv: (0, schema_1.UniformSpec)('v2'),
    uEdgeScale: (0, schema_1.UniformSpec)('f'),
};
const EdgeShaderCode = (0, shader_code_1.ShaderCode)('edge', quad_vert_1.quad_vert, edge_frag_1.edge_frag);
function getEdgeRenderable(ctx, maskTexture) {
    const width = maskTexture.getWidth();
    const height = maskTexture.getHeight();
    const values = {
        ...util_1.QuadValues,
        tMaskTexture: mol_util_1.ValueCell.create(maskTexture),
        uTexSizeInv: mol_util_1.ValueCell.create(linear_algebra_1.Vec2.create(1 / width, 1 / height)),
        uEdgeScale: mol_util_1.ValueCell.create(1),
    };
    const schema = { ...EdgeSchema };
    const renderItem = (0, render_item_1.createComputeRenderItem)(ctx, 'triangles', EdgeShaderCode, schema, values);
    return (0, renderable_1.createComputeRenderable)(renderItem, values);
}
//
const DimSchema = {
    ...util_1.QuadSchema,
    tDepthTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'nearest'),
    tMaskTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    uTexSizeInv: (0, schema_1.UniformSpec)('v2'),
    uIsOrtho: (0, schema_1.UniformSpec)('f'),
    uNear: (0, schema_1.UniformSpec)('f'),
    uFar: (0, schema_1.UniformSpec)('f'),
    uFogNear: (0, schema_1.UniformSpec)('f'),
    uFogFar: (0, schema_1.UniformSpec)('f'),
};
const DimShaderCode = (0, shader_code_1.ShaderCode)('dim', quad_vert_1.quad_vert, dim_frag_1.dim_frag);
function getDimRenderable(ctx, depthTexture, maskTexture) {
    const width = maskTexture.getWidth();
    const height = maskTexture.getHeight();
    const values = {
        ...util_1.QuadValues,
        tDepthTexture: mol_util_1.ValueCell.create(depthTexture),
        tMaskTexture: mol_util_1.ValueCell.create(maskTexture),
        uTexSizeInv: mol_util_1.ValueCell.create(linear_algebra_1.Vec2.create(1 / width, 1 / height)),
        uIsOrtho: mol_util_1.ValueCell.create(0),
        uNear: mol_util_1.ValueCell.create(1),
        uFar: mol_util_1.ValueCell.create(10000),
        uFogNear: mol_util_1.ValueCell.create(1),
        uFogFar: mol_util_1.ValueCell.create(10000),
    };
    const schema = { ...DimSchema };
    const renderItem = (0, render_item_1.createComputeRenderItem)(ctx, 'triangles', DimShaderCode, schema, values);
    return (0, renderable_1.createComputeRenderable)(renderItem, values);
}
//
const OverlaySchema = {
    ...util_1.QuadSchema,
    tEdgeTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    tMaskTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    tDimTexture: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    uTexSizeInv: (0, schema_1.UniformSpec)('v2'),
    uHighlightEdgeColor: (0, schema_1.UniformSpec)('v3'),
    uSelectEdgeColor: (0, schema_1.UniformSpec)('v3'),
    uHighlightEdgeStrength: (0, schema_1.UniformSpec)('f'),
    uSelectEdgeStrength: (0, schema_1.UniformSpec)('f'),
    uGhostEdgeStrength: (0, schema_1.UniformSpec)('f'),
    uDepthTest: (0, schema_1.UniformSpec)('b'),
    uInnerEdgeFactor: (0, schema_1.UniformSpec)('f'),
    uHighlightFillColor: (0, schema_1.UniformSpec)('v3'),
    uSelectFillColor: (0, schema_1.UniformSpec)('v3'),
    uHighlightFillStrength: (0, schema_1.UniformSpec)('f'),
    uSelectFillStrength: (0, schema_1.UniformSpec)('f'),
    uDimColor: (0, schema_1.UniformSpec)('v3'),
    uDimStrength: (0, schema_1.UniformSpec)('f'),
    tSsaoDepth: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'linear'),
    uOcclusionColor: (0, schema_1.UniformSpec)('v3'),
    uFogColor: (0, schema_1.UniformSpec)('v3'),
    uTransparentBackground: (0, schema_1.UniformSpec)('b'),
    uOcclusionOffset: (0, schema_1.UniformSpec)('v2'),
    tBase: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'nearest'),
    tShaded: (0, schema_1.TextureSpec)('texture', 'rgba', 'ubyte', 'nearest'),
    dMarkingShading: (0, schema_1.DefineSpec)('string', ['off', 'ssao', 'traced']),
};
const OverlayShaderCode = (0, shader_code_1.ShaderCode)('overlay', quad_vert_1.quad_vert, overlay_frag_1.overlay_frag);
function getOverlayRenderable(ctx, edgeTexture, maskTexture) {
    const width = edgeTexture.getWidth();
    const height = edgeTexture.getHeight();
    const values = {
        ...util_1.QuadValues,
        tEdgeTexture: mol_util_1.ValueCell.create(edgeTexture),
        tMaskTexture: mol_util_1.ValueCell.create(maskTexture),
        // placeholder until dimming is used
        tDimTexture: mol_util_1.ValueCell.create(maskTexture),
        uTexSizeInv: mol_util_1.ValueCell.create(linear_algebra_1.Vec2.create(1 / width, 1 / height)),
        uHighlightEdgeColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uSelectEdgeColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uHighlightEdgeStrength: mol_util_1.ValueCell.create(1),
        uSelectEdgeStrength: mol_util_1.ValueCell.create(1),
        uGhostEdgeStrength: mol_util_1.ValueCell.create(0),
        uDepthTest: mol_util_1.ValueCell.create(false),
        uInnerEdgeFactor: mol_util_1.ValueCell.create(0),
        uHighlightFillColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uSelectFillColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uHighlightFillStrength: mol_util_1.ValueCell.create(0),
        uSelectFillStrength: mol_util_1.ValueCell.create(0),
        uDimColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uDimStrength: mol_util_1.ValueCell.create(0),
        // placeholders until marking shading is used
        tSsaoDepth: mol_util_1.ValueCell.create(maskTexture),
        uOcclusionColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uFogColor: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec3)()),
        uTransparentBackground: mol_util_1.ValueCell.create(false),
        uOcclusionOffset: mol_util_1.ValueCell.create((0, linear_algebra_1.Vec2)()),
        tBase: mol_util_1.ValueCell.create(maskTexture),
        tShaded: mol_util_1.ValueCell.create(maskTexture),
        dMarkingShading: mol_util_1.ValueCell.create('off'),
    };
    const schema = { ...OverlaySchema };
    const renderItem = (0, render_item_1.createComputeRenderItem)(ctx, 'triangles', OverlayShaderCode, schema, values);
    return (0, renderable_1.createComputeRenderable)(renderItem, values);
}
