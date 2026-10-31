"use strict";
/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Áron Samuel Kovács <aron.kovacs@mail.muni.cz>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DrawPass = void 0;
const mol_util_1 = require("../../mol-util/index.js");
const linear_algebra_1 = require("../../mol-math/linear-algebra.js");
const stereo_1 = require("../camera/stereo.js");
const wboit_1 = require("./wboit.js");
const dpoit_1 = require("./dpoit.js");
const postprocessing_1 = require("./postprocessing.js");
const marking_1 = require("./marking.js");
const util_1 = require("../../mol-gl/compute/util.js");
const debug_1 = require("../../mol-util/debug.js");
const dof_1 = require("./dof.js");
const bloom_1 = require("./bloom.js");
const ssao_1 = require("./ssao.js");
class DrawPass {
    setTransparency(transparency) {
        if (transparency === 'wboit') {
            this.transparencyMode = this.wboit.supported ? 'wboit' : 'blended';
            if (debug_1.isDebugMode && !this.wboit.supported) {
                console.log('Missing "wboit" support, falling back to "blended".');
            }
        }
        else if (transparency === 'dpoit') {
            this.transparencyMode = this.dpoit.supported ? 'dpoit' : 'blended';
            if (debug_1.isDebugMode && !this.dpoit.supported) {
                console.log('Missing "dpoit" support, falling back to "blended".');
            }
        }
        else {
            this.transparencyMode = 'blended';
        }
        this.depthTextureOpaque.detachFramebuffer(this.postprocessing.target.framebuffer, 'depth');
        this.marking.invalidate();
    }
    get transparency() {
        return this.transparencyMode;
    }
    constructor(webgl, assetManager, width, height, transparency) {
        this.webgl = webgl;
        this.transparencyMode = 'blended';
        const { extensions, resources, isWebGL2 } = webgl;
        this.drawTarget = webgl.createDrawTarget();
        this.colorTarget = webgl.createRenderTarget(width, height, 'depth-stencil', 'uint8', 'linear');
        this.transparentColorTarget = webgl.createRenderTarget(width, height, 'none', 'uint8', 'linear');
        this.packedDepth = !extensions.depthTexture;
        this.depthTargetTransparent = webgl.createRenderTarget(width, height, 'depth-stencil', 'uint8', 'nearest');
        this.depthTextureTransparent = this.depthTargetTransparent.texture;
        this.depthTargetOpaque = this.packedDepth ? webgl.createRenderTarget(width, height, 'depth-stencil') : null;
        this.depthTextureOpaque = this.depthTargetOpaque ? this.depthTargetOpaque.texture : resources.texture('image-depth', 'depth-stencil', isWebGL2 ? 'float-stencil' : 'uint24-8', 'nearest');
        if (!this.packedDepth) {
            this.depthTextureOpaque.define(width, height);
        }
        this.wboit = new wboit_1.WboitPass(webgl, width, height);
        this.dpoit = new dpoit_1.DpoitPass(webgl, width, height, this.colorTarget.depthRenderbuffer);
        this.marking = new marking_1.MarkingPass(webgl, width, height);
        this.postprocessing = new postprocessing_1.PostprocessingPass(webgl, assetManager, this);
        this.ssaoShading = { name: 'ssao', ssao: this.postprocessing.ssao.ssaoDepthTexture };
        this.antialiasing = new postprocessing_1.AntialiasingPass(webgl, width, height);
        this.dof = new dof_1.DofPass(webgl, width, height);
        this.copyFbo = (0, util_1.createCopyRenderable)(webgl, this.colorTarget.texture);
        this.setTransparency(transparency);
    }
    getByteCount() {
        return (this.drawTarget.getByteCount() +
            this.colorTarget.getByteCount() +
            this.transparentColorTarget.getByteCount() +
            this.depthTargetTransparent.getByteCount() +
            (this.depthTargetOpaque
                ? this.depthTargetOpaque.getByteCount()
                : this.depthTextureOpaque.getByteCount()) +
            this.wboit.getByteCount() +
            this.dpoit.getByteCount() +
            this.marking.getByteCount() +
            this.postprocessing.getByteCount() +
            this.antialiasing.getByteCount() +
            this.dof.getByteCount());
    }
    reset() {
        this.wboit.reset();
        this.dpoit.reset();
        this.postprocessing.reset();
        this.marking.invalidate();
    }
    setSize(width, height) {
        const w = this.colorTarget.getWidth();
        const h = this.colorTarget.getHeight();
        if (width !== w || height !== h) {
            this.colorTarget.setSize(width, height);
            this.depthTargetTransparent.setSize(width, height);
            this.transparentColorTarget.setSize(width, height);
            if (this.depthTargetOpaque) {
                this.depthTargetOpaque.setSize(width, height);
            }
            else {
                this.depthTextureOpaque.define(width, height);
            }
            mol_util_1.ValueCell.update(this.copyFbo.values.uTexSize, linear_algebra_1.Vec2.set(this.copyFbo.values.uTexSize.ref.value, width, height));
        }
        if (this.wboit.supported) {
            this.wboit.setSize(width, height);
        }
        if (this.dpoit.supported) {
            this.dpoit.setSize(width, height);
        }
        this.marking.setSize(width, height);
        this.postprocessing.setSize(width, height);
        this.antialiasing.setSize(width, height);
        this.dof.setSize(width, height);
    }
    renderEmissiveBloom(renderer, camera, scene, transparency) {
        var _a;
        const bloom = this.postprocessing.bloom;
        bloom.emissiveTarget.bind();
        // (0,0,0,0) clear so the MAX blend in renderEmissiveTransparent isn't polluted by a white clear
        renderer.clear(false, true, true);
        // occlude emitters against real opaque depth so glow can't bleed through opaque foreground; packed depth builds its own
        const occludeWithOpaqueDepth = !this.packedDepth;
        if (occludeWithOpaqueDepth) {
            this.depthTextureOpaque.attachFramebuffer(bloom.emissiveTarget.framebuffer, 'depth');
        }
        renderer.renderEmissiveOpaque(scene.primitives, camera, this.depthTextureTransparent, occludeWithOpaqueDepth);
        if (transparency && scene.opacityAverage < 1) {
            renderer.renderEmissiveTransparent(scene.primitives, camera, this.depthTextureTransparent);
        }
        if (occludeWithOpaqueDepth) {
            this.depthTextureOpaque.detachFramebuffer(bloom.emissiveTarget.framebuffer, 'depth');
            (_a = bloom.emissiveTarget.depthRenderbuffer) === null || _a === void 0 ? void 0 : _a.attachFramebuffer(bloom.emissiveTarget.framebuffer);
        }
    }
    _renderBloom(renderer, camera, scene, postprocessingProps) {
        if (!bloom_1.BloomPass.isEnabled(postprocessingProps) || postprocessingProps.bloom.name !== 'on')
            return false;
        const bloom = this.postprocessing.bloom;
        const params = postprocessingProps.bloom.params;
        const emissiveBloom = params.mode === 'emissive';
        if (emissiveBloom && scene.emissiveAverage === 0)
            return false;
        if (emissiveBloom) {
            this.renderEmissiveBloom(renderer, camera, scene, params.transparency);
        }
        // Clear transparent buffers when opaque-only so luminosity doesn't sample stale halos.
        if (scene.opacityAverage >= 1) {
            this.transparentColorTarget.bind();
            renderer.clear(false, false, true);
            this.depthTargetTransparent.bind();
            renderer.clearDepth(true);
        }
        bloom.update(this.colorTarget.texture, this.transparentColorTarget.texture, bloom.emissiveTarget.texture, this.depthTextureOpaque, this.depthTextureTransparent, params, camera, true);
        bloom.render(camera.viewport);
        return true;
    }
    _renderDpoit(renderer, camera, scene, iterations, transparentBackground, postprocessingProps) {
        if (!this.dpoit.supported)
            throw new Error('expected dpoit to be supported');
        this.depthTextureOpaque.attachFramebuffer(this.colorTarget.framebuffer, 'depth');
        renderer.clear(true);
        // render opaque primitives
        if (scene.hasOpaque) {
            renderer.renderOpaque(scene.primitives, camera);
        }
        this.depthTextureOpaque.detachFramebuffer(this.colorTarget.framebuffer, 'depth');
        if (postprocessing_1.PostprocessingPass.isTransparentDepthRequired(scene, postprocessingProps)) {
            this.depthTargetTransparent.bind();
            renderer.clearDepth(true);
            if (scene.opacityAverage < 1) {
                renderer.renderDepthTransparent(scene.primitives, camera, this.depthTextureOpaque);
            }
        }
        // render transparent primitives
        const isPostprocessingEnabled = postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps);
        if (scene.opacityAverage < 1) {
            const target = isPostprocessingEnabled ? this.transparentColorTarget : this.colorTarget;
            if (isPostprocessingEnabled) {
                target.bind();
                renderer.clear(false, false, true);
            }
            const dpoitTextures = this.dpoit.bind();
            renderer.renderDpoitTransparent(scene.primitives, camera, this.depthTextureOpaque, dpoitTextures);
            for (let i = 0; i < iterations; i++) {
                if (debug_1.isTimingMode)
                    this.webgl.timer.mark('DpoitPass.layer');
                const dpoitTextures = this.dpoit.bindDualDepthPeeling();
                renderer.renderDpoitTransparent(scene.primitives, camera, this.depthTextureOpaque, dpoitTextures);
                if (iterations > 1) {
                    target.bind();
                    this.dpoit.renderBlendBack();
                }
                if (debug_1.isTimingMode)
                    this.webgl.timer.markEnd('DpoitPass.layer');
            }
            // evaluate dpoit
            target.bind();
            this.dpoit.render();
        }
        if (postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps)) {
            this.postprocessing.render(camera, scene, false, transparentBackground, renderer.props.backgroundColor, postprocessingProps, renderer.light, renderer.ambientColor, this._renderBloom(renderer, camera, scene, postprocessingProps));
        }
        // render transparent volumes
        if (scene.volumes.renderables.length > 0) {
            renderer.renderVolume(scene.volumes, camera, this.depthTextureOpaque);
        }
    }
    _renderWboit(renderer, camera, scene, transparentBackground, postprocessingProps) {
        if (!this.wboit.supported)
            throw new Error('expected wboit to be supported');
        this.depthTextureOpaque.attachFramebuffer(this.colorTarget.framebuffer, 'depth');
        renderer.clear(true);
        // render opaque primitives
        if (scene.hasOpaque) {
            renderer.renderOpaque(scene.primitives, camera);
        }
        if (postprocessing_1.PostprocessingPass.isTransparentDepthRequired(scene, postprocessingProps)) {
            this.depthTargetTransparent.bind();
            renderer.clearDepth(true);
            if (scene.opacityAverage < 1) {
                renderer.renderDepthTransparent(scene.primitives, camera, this.depthTextureOpaque);
            }
        }
        // render transparent primitives
        const isPostprocessingEnabled = postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps);
        if (scene.opacityAverage < 1) {
            const target = isPostprocessingEnabled ? this.transparentColorTarget : this.colorTarget;
            if (isPostprocessingEnabled) {
                target.bind();
                renderer.clear(false, false, true);
            }
            this.wboit.bind();
            renderer.renderWboitTransparent(scene.primitives, camera, this.depthTextureOpaque);
            // evaluate wboit
            target.bind();
            this.wboit.render();
        }
        if (postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps)) {
            this.postprocessing.render(camera, scene, false, transparentBackground, renderer.props.backgroundColor, postprocessingProps, renderer.light, renderer.ambientColor, this._renderBloom(renderer, camera, scene, postprocessingProps));
        }
        // render volumes
        if (scene.volumes.renderables.length > 0) {
            this.wboit.bind();
            renderer.renderWboitTransparent(scene.volumes, camera, this.depthTextureOpaque);
            // evaluate wboit
            const target = isPostprocessingEnabled ? this.postprocessing.target : this.colorTarget;
            target.bind();
            this.wboit.render();
        }
    }
    _renderBlended(renderer, camera, scene, toDrawingBuffer, transparentBackground, postprocessingProps) {
        var _a, _b, _c, _d, _e, _f;
        if (toDrawingBuffer) {
            this.drawTarget.bind();
        }
        else {
            if (!this.packedDepth) {
                this.depthTextureOpaque.attachFramebuffer(this.colorTarget.framebuffer, 'depth');
            }
            else {
                this.colorTarget.bind();
            }
        }
        renderer.clear(true);
        if (scene.hasOpaque) {
            renderer.renderOpaque(scene.primitives, camera);
        }
        if (!toDrawingBuffer) {
            // do a depth pass if not rendering to drawing buffer and
            // extensions.depthTexture is unsupported (i.e. depthTarget is set)
            if (this.depthTargetOpaque) {
                this.depthTargetOpaque.bind();
                renderer.clearDepth(true);
                renderer.renderDepthOpaque(scene.primitives, camera);
                this.colorTarget.bind();
            }
            if (postprocessing_1.PostprocessingPass.isTransparentDepthRequired(scene, postprocessingProps)) {
                this.depthTargetTransparent.bind();
                renderer.clearDepth(true);
                if (scene.opacityAverage < 1) {
                    renderer.renderDepthTransparent(scene.primitives, camera, this.depthTextureOpaque);
                }
            }
            // render transparent primitives
            const isPostprocessingEnabled = postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps);
            if (scene.opacityAverage < 1) {
                if (isPostprocessingEnabled) {
                    this.transparentColorTarget.bind();
                    renderer.clear(false, false, true);
                    if (!this.packedDepth) {
                        this.depthTextureOpaque.attachFramebuffer(this.transparentColorTarget.framebuffer, 'depth');
                    }
                    else {
                        (_a = this.colorTarget.depthRenderbuffer) === null || _a === void 0 ? void 0 : _a.attachFramebuffer(this.transparentColorTarget.framebuffer);
                    }
                }
                renderer.renderBlendedTransparent(scene.primitives, camera);
                if (isPostprocessingEnabled) {
                    if (!this.packedDepth) {
                        this.depthTextureOpaque.detachFramebuffer(this.transparentColorTarget.framebuffer, 'depth');
                    }
                    else {
                        (_b = this.colorTarget.depthRenderbuffer) === null || _b === void 0 ? void 0 : _b.detachFramebuffer(this.transparentColorTarget.framebuffer);
                    }
                }
            }
            if (isPostprocessingEnabled) {
                if (!this.packedDepth) {
                    this.depthTextureOpaque.detachFramebuffer(this.postprocessing.target.framebuffer, 'depth');
                }
                else {
                    (_c = this.colorTarget.depthRenderbuffer) === null || _c === void 0 ? void 0 : _c.detachFramebuffer(this.postprocessing.target.framebuffer);
                }
                this.postprocessing.render(camera, scene, false, transparentBackground, renderer.props.backgroundColor, postprocessingProps, renderer.light, renderer.ambientColor, this._renderBloom(renderer, camera, scene, postprocessingProps));
                if (!this.packedDepth) {
                    this.depthTextureOpaque.attachFramebuffer(this.postprocessing.target.framebuffer, 'depth');
                }
                else {
                    (_d = this.colorTarget.depthRenderbuffer) === null || _d === void 0 ? void 0 : _d.attachFramebuffer(this.postprocessing.target.framebuffer);
                }
            }
            if (scene.volumes.renderables.length > 0) {
                const target = postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps)
                    ? this.postprocessing.target : this.colorTarget;
                if (!this.packedDepth) {
                    this.depthTextureOpaque.detachFramebuffer(target.framebuffer, 'depth');
                }
                else {
                    (_e = this.colorTarget.depthRenderbuffer) === null || _e === void 0 ? void 0 : _e.detachFramebuffer(target.framebuffer);
                }
                target.bind();
                renderer.renderVolume(scene.volumes, camera, this.depthTextureOpaque);
                if (!this.packedDepth) {
                    this.depthTextureOpaque.attachFramebuffer(target.framebuffer, 'depth');
                }
                else {
                    (_f = this.colorTarget.depthRenderbuffer) === null || _f === void 0 ? void 0 : _f.attachFramebuffer(target.framebuffer);
                }
                target.bind();
            }
        }
        else if (scene.opacityAverage < 1) {
            renderer.renderBlendedTransparent(scene.primitives, camera);
        }
    }
    _render(ctx, toDrawingBuffer, transparentBackground, props, skipMarking) {
        const { renderer, camera, scene, frame } = ctx;
        if (camera.disabled)
            return;
        const volumeRendering = scene.volumes.renderables.length > 0;
        const postprocessingEnabled = postprocessing_1.PostprocessingPass.isEnabled(props.postprocessing);
        const antialiasingEnabled = postprocessing_1.AntialiasingPass.isEnabled(props.postprocessing);
        const dofEnabled = dof_1.DofPass.isEnabled(props.postprocessing);
        const hasMarking = !skipMarking && marking_1.MarkingPass.hasMarking(scene, props);
        // marking is composed onto the finished image, which therefore has to be readable
        const offscreen = !toDrawingBuffer || hasMarking;
        const { x, y, width, height } = camera.viewport;
        renderer.setViewport(x, y, width, height);
        renderer.update(camera, scene, frame);
        if (transparentBackground && !antialiasingEnabled && !dofEnabled && !offscreen && !postprocessingEnabled) {
            this.drawTarget.bind();
            renderer.clear(false);
        }
        let oitEnabled = false;
        if (this.transparencyMode === 'wboit' && this.wboit.supported) {
            this._renderWboit(renderer, camera, scene, transparentBackground, props.postprocessing);
            oitEnabled = true;
        }
        else if (this.transparencyMode === 'dpoit' && this.dpoit.supported) {
            this._renderDpoit(renderer, camera, scene, props.dpoitIterations, transparentBackground, props.postprocessing);
            oitEnabled = true;
        }
        else {
            this._renderBlended(renderer, camera, scene, !volumeRendering && !postprocessingEnabled && !antialiasingEnabled && !dofEnabled && !offscreen, transparentBackground, props.postprocessing);
        }
        const target = postprocessingEnabled
            ? this.postprocessing.target
            : offscreen || volumeRendering || oitEnabled || dofEnabled
                ? this.colorTarget
                : this.drawTarget;
        target.bind();
        this._renderHelpers(ctx, target);
        const output = this._renderOutput(camera, scene, props, { offscreen, postprocessingEnabled, antialiasingEnabled, dofEnabled, volumeRendering, oitEnabled });
        if (!output) {
            this.marking.invalidate();
        }
        else if (!skipMarking) {
            this.marking.present(ctx, props, { base: output, toDrawingBuffer, offsets: marking_1.SingleSample, restart: true, samples: 1, shading: this.getMarkingShading(props.postprocessing) });
        }
        this.webgl.gl.flush();
    }
    _renderHelpers(ctx, target) {
        const { renderer, camera, helper, frame } = ctx;
        if (helper.debug.isEnabled || helper.pointer.isEnabled) {
            if (!this.packedDepth) {
                this.depthTextureOpaque.attachFramebuffer(target.framebuffer, 'depth');
            }
            if (helper.debug.isEnabled) {
                helper.debug.syncVisibility();
                for (const scene of helper.debug.scenes) {
                    renderer.renderBlended(scene, camera);
                }
            }
            if (helper.pointer.isEnabled) {
                helper.pointer.setCamera(camera);
                renderer.update(helper.pointer.camera, helper.pointer.scene, frame);
                renderer.renderBlended(helper.pointer.scene, helper.pointer.camera);
            }
            if (!this.packedDepth) {
                this.depthTextureOpaque.detachFramebuffer(target.framebuffer, 'depth');
            }
        }
        if (helper.handle.isEnabled) {
            renderer.renderBlended(helper.handle.scene, camera);
        }
        if (helper.camera.isEnabled) {
            helper.camera.update(camera);
            renderer.update(helper.camera.camera, helper.camera.scene, frame);
            renderer.renderBlended(helper.camera.scene, helper.camera.camera);
        }
    }
    /** Returns the target the finished image ended up in, or undefined when it went to the drawing buffer. */
    _renderOutput(camera, scene, props, flags) {
        var _a;
        const { offscreen, postprocessingEnabled, antialiasingEnabled, dofEnabled, volumeRendering, oitEnabled } = flags;
        const toBuffer = !offscreen;
        let needsTargetCopy = false;
        if (antialiasingEnabled) {
            const input = postprocessingEnabled
                ? this.postprocessing.target.texture
                : this.colorTarget.texture;
            this.antialiasing.render(camera, input, toBuffer && !dofEnabled, props.postprocessing);
        }
        else if (toBuffer && !dofEnabled) {
            needsTargetCopy = true;
        }
        if (dofEnabled && props.postprocessing.dof.name === 'on') {
            const input = antialiasingEnabled
                ? this.antialiasing.target.texture
                : postprocessingEnabled
                    ? this.postprocessing.target.texture
                    : this.colorTarget.texture;
            this.dof.update(camera, input, ((_a = this.depthTargetOpaque) === null || _a === void 0 ? void 0 : _a.texture) || this.depthTextureOpaque, this.depthTextureTransparent, props.postprocessing.dof.params, scene.boundingSphereVisible);
            this.dof.render(camera.viewport, toBuffer ? undefined : this.getColorTarget(props.postprocessing));
        }
        else if (toBuffer && !antialiasingEnabled) {
            needsTargetCopy = true;
        }
        if (needsTargetCopy) {
            if (postprocessingEnabled) {
                this.copyToDrawingBuffer(this.postprocessing.target, camera.viewport);
            }
            else if (volumeRendering || oitEnabled) {
                this.copyToDrawingBuffer(this.colorTarget, camera.viewport);
            }
        }
        return offscreen ? this.getColorTarget(props.postprocessing) : undefined;
    }
    copyToDrawingBuffer(src, viewport) {
        const { gl, state } = this.webgl;
        if (this.copyFbo.values.tColor.ref.value !== src.texture) {
            mol_util_1.ValueCell.update(this.copyFbo.values.tColor, src.texture);
            this.copyFbo.update();
        }
        this.drawTarget.bind();
        state.enable(gl.SCISSOR_TEST);
        state.disable(gl.BLEND);
        state.disable(gl.DEPTH_TEST);
        state.depthMask(false);
        const { x, y, width, height } = viewport;
        state.viewport(x, y, width, height);
        state.scissor(x, y, width, height);
        this.copyFbo.render();
    }
    render(ctx, props, toDrawingBuffer, skipMarking = false) {
        if (debug_1.isTimingMode)
            this.webgl.timer.mark('DrawPass.render');
        const { renderer, camera, scene } = ctx;
        this.postprocessing.setTransparentBackground(props.transparentBackground);
        const transparentBackground = this.isTransparentBackground(scene, props);
        renderer.setTransparentBackground(transparentBackground);
        renderer.setDrawingBufferSize(this.colorTarget.getWidth(), this.colorTarget.getHeight());
        renderer.setPixelRatio(this.webgl.pixelRatio);
        if (stereo_1.StereoCamera.is(camera)) {
            if (debug_1.isTimingMode)
                this.webgl.timer.mark('StereoCamera.left');
            this._render({ ...ctx, camera: camera.left }, toDrawingBuffer, transparentBackground, props, skipMarking);
            if (debug_1.isTimingMode)
                this.webgl.timer.markEnd('StereoCamera.left');
            if (debug_1.isTimingMode)
                this.webgl.timer.mark('StereoCamera.right');
            this._render({ ...ctx, camera: camera.right }, toDrawingBuffer, transparentBackground, props, skipMarking);
            if (debug_1.isTimingMode)
                this.webgl.timer.markEnd('StereoCamera.right');
            // only the second eye is left in the target, which is not a valid recompose source
            this.marking.invalidate();
        }
        else {
            this._render({ ...ctx, camera }, toDrawingBuffer, transparentBackground, props, skipMarking);
        }
        if (debug_1.isTimingMode)
            this.webgl.timer.markEnd('DrawPass.render');
    }
    isTransparentBackground(scene, props) {
        const pp = props.postprocessing;
        const backgroundEnabled = this.postprocessing.background.isEnabled(pp);
        // premultiplied scene so bloom can composite the solid background last
        const bloomCompositesBackground = !props.transparentBackground && !backgroundEnabled &&
            bloom_1.BloomPass.isEnabled(pp) && pp.bloom.name === 'on' &&
            !(pp.bloom.params.mode === 'emissive' && scene.emissiveAverage === 0);
        return props.transparentBackground || backgroundEnabled || bloomCompositesBackground;
    }
    /** shading of the last render that marking tint and dim keep, or null if there is none */
    getMarkingShading(postprocessingProps) {
        return ssao_1.SsaoPass.isEnabled(postprocessingProps) ? this.ssaoShading : null;
    }
    getColorTarget(postprocessingProps) {
        if (dof_1.DofPass.isEnabled(postprocessingProps)) {
            return this.dof.target;
        }
        else if (postprocessing_1.AntialiasingPass.isEnabled(postprocessingProps)) {
            return this.antialiasing.target;
        }
        else if (postprocessing_1.PostprocessingPass.isEnabled(postprocessingProps)) {
            return this.postprocessing.target;
        }
        return this.colorTarget;
    }
}
exports.DrawPass = DrawPass;
