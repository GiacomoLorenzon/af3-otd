"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Renderer = exports.RendererParams = exports.MarkingType = exports.PickType = void 0;
exports.getTransformedLightDirection = getTransformedLightDirection;
const util_1 = require("../mol-canvas3d/camera/util.js");
const linear_algebra_1 = require("../mol-math/linear-algebra.js");
const renderable_1 = require("./renderable.js");
const color_1 = require("../mol-util/color/index.js");
const mol_util_1 = require("../mol-util/index.js");
const param_definition_1 = require("../mol-util/param-definition.js");
const misc_1 = require("../mol-math/misc.js");
const array_1 = require("../mol-util/array.js");
const interpolate_1 = require("../mol-math/interpolate.js");
const debug_1 = require("../mol-util/debug.js");
const frustum3d_1 = require("../mol-math/geometry/primitives/frustum3d.js");
const plane3d_1 = require("../mol-math/geometry/primitives/plane3d.js");
const geometry_1 = require("../mol-math/geometry.js");
const clip_1 = require("../mol-util/clip.js");
var PickType;
(function (PickType) {
    PickType[PickType["None"] = 0] = "None";
    PickType[PickType["Object"] = 1] = "Object";
    PickType[PickType["Instance"] = 2] = "Instance";
    PickType[PickType["Group"] = 3] = "Group";
})(PickType || (exports.PickType = PickType = {}));
var MarkingType;
(function (MarkingType) {
    MarkingType[MarkingType["None"] = 0] = "None";
    MarkingType[MarkingType["Depth"] = 1] = "Depth";
    MarkingType[MarkingType["Mask"] = 2] = "Mask";
})(MarkingType || (exports.MarkingType = MarkingType = {}));
exports.RendererParams = {
    backgroundColor: param_definition_1.ParamDefinition.Color((0, color_1.Color)(0x000000), { description: 'Background color of the 3D canvas' }),
    pickingAlphaThreshold: param_definition_1.ParamDefinition.Numeric(0.5, { min: 0.0, max: 1.0, step: 0.01 }, { description: 'The minimum opacity value needed for an object to be pickable.' }),
    colorMarker: param_definition_1.ParamDefinition.Boolean(true, { description: 'Tint marked and dim unmarked objects, by the marking pass when enabled, otherwise in the material color.' }),
    highlightColor: param_definition_1.ParamDefinition.Color(color_1.Color.fromNormalizedRgb(1.0, 0.4, 0.6)),
    selectColor: param_definition_1.ParamDefinition.Color(color_1.Color.fromNormalizedRgb(0.2, 1.0, 0.1)),
    dimColor: param_definition_1.ParamDefinition.Color(color_1.Color.fromNormalizedRgb(1.0, 1.0, 1.0)),
    highlightStrength: param_definition_1.ParamDefinition.Numeric(0.3, { min: 0.0, max: 1.0, step: 0.1 }),
    selectStrength: param_definition_1.ParamDefinition.Numeric(0.3, { min: 0.0, max: 1.0, step: 0.1 }),
    dimStrength: param_definition_1.ParamDefinition.Numeric(0.0, { min: 0.0, max: 1.0, step: 0.1 }),
    markerPriority: param_definition_1.ParamDefinition.Select(1, [[1, 'Highlight'], [2, 'Select']]),
    xrayEdgeFalloff: param_definition_1.ParamDefinition.Numeric(1, { min: 0.0, max: 3.0, step: 0.1 }),
    celSteps: param_definition_1.ParamDefinition.Numeric(5, { min: 2, max: 16, step: 1 }),
    exposure: param_definition_1.ParamDefinition.Numeric(1, { min: 0.0, max: 3.0, step: 0.01 }),
    light: param_definition_1.ParamDefinition.ObjectList({
        inclination: param_definition_1.ParamDefinition.Numeric(150, { min: 0, max: 180, step: 1 }),
        azimuth: param_definition_1.ParamDefinition.Numeric(320, { min: 0, max: 360, step: 1 }),
        color: param_definition_1.ParamDefinition.Color(color_1.Color.fromNormalizedRgb(1.0, 1.0, 1.0)),
        intensity: param_definition_1.ParamDefinition.Numeric(0.6, { min: 0.0, max: 5.0, step: 0.01 }),
    }, o => color_1.Color.toHexString(o.color), { defaultValue: [{
                inclination: 150,
                azimuth: 320,
                color: color_1.Color.fromNormalizedRgb(1.0, 1.0, 1.0),
                intensity: 0.6
            }] }),
    ambientColor: param_definition_1.ParamDefinition.Color(color_1.Color.fromNormalizedRgb(1.0, 1.0, 1.0)),
    ambientIntensity: param_definition_1.ParamDefinition.Numeric(0.4, { min: 0.0, max: 2.0, step: 0.01 }),
    enableAnimation: param_definition_1.ParamDefinition.Boolean(true, { description: 'Enable time-based animations.' }),
};
const tmpDir = (0, linear_algebra_1.Vec3)();
const tmpColor = (0, linear_algebra_1.Vec3)();
function getLight(props, light) {
    const count = props.length;
    const { direction, color } = light || {
        direction: (new Array(count * 3)).fill(0),
        color: (new Array(count * 3)).fill(0),
    };
    for (let i = 0; i < count; ++i) {
        const p = props[i];
        linear_algebra_1.Vec3.directionFromSpherical(tmpDir, (0, misc_1.degToRad)(p.inclination), (0, misc_1.degToRad)(p.azimuth), 1);
        linear_algebra_1.Vec3.toArray(tmpDir, direction, i * 3);
        linear_algebra_1.Vec3.scale(tmpColor, color_1.Color.toVec3Normalized(tmpColor, p.color), p.intensity);
        linear_algebra_1.Vec3.toArray(tmpColor, color, i * 3);
    }
    return { count, direction, color };
}
function getTransformedLightDirection(light, t) {
    const tld = new Array(light.count * 3);
    for (let i = 0, il = light.count; i < il; ++i) {
        linear_algebra_1.Vec3.fromArray(tmpDir, light.direction, i * 3);
        linear_algebra_1.Vec3.transformDirection(tmpDir, tmpDir, t);
        linear_algebra_1.Vec3.toArray(tmpDir, tld, i * 3);
    }
    return tld;
}
var Renderer;
(function (Renderer) {
    let Flag;
    (function (Flag) {
        Flag[Flag["None"] = 0] = "None";
        Flag[Flag["BlendedFront"] = 1] = "BlendedFront";
        Flag[Flag["BlendedBack"] = 2] = "BlendedBack";
        Flag[Flag["DepthBack"] = 3] = "DepthBack";
        Flag[Flag["SolidInteriorMark"] = 4] = "SolidInteriorMark";
        Flag[Flag["SolidInteriorFill"] = 5] = "SolidInteriorFill";
    })(Flag || (Flag = {}));
    let Mask;
    (function (Mask) {
        Mask[Mask["All"] = 0] = "All";
        Mask[Mask["Opaque"] = 1] = "Opaque";
        Mask[Mask["Transparent"] = 2] = "Transparent";
    })(Mask || (Mask = {}));
    function create(ctx, props = {}) {
        var _a;
        const { gl, state, stats, extensions } = ctx;
        const p = param_definition_1.ParamDefinition.merge(exports.RendererParams, param_definition_1.ParamDefinition.getDefaultValues(exports.RendererParams), props);
        const light = getLight(p.light);
        const viewport = (0, util_1.Viewport)();
        const drawingBufferSize = linear_algebra_1.Vec2.create(gl.drawingBufferWidth, gl.drawingBufferHeight);
        const bgColor = color_1.Color.toVec3Normalized((0, linear_algebra_1.Vec3)(), p.backgroundColor);
        let transparentBackground = false;
        let isOccluded = null;
        const emptyDepthTexture = ctx.resources.texture('image-uint8', 'rgba', 'ubyte', 'nearest');
        emptyDepthTexture.define(1, 1);
        emptyDepthTexture.load({ array: new Uint8Array([255, 255, 255, 255]), width: 1, height: 1 });
        const sharedTexturesList = [
            ['tDepth', emptyDepthTexture]
        ];
        const model = (0, linear_algebra_1.Mat4)();
        const view = (0, linear_algebra_1.Mat4)();
        const invView = (0, linear_algebra_1.Mat4)();
        const modelView = (0, linear_algebra_1.Mat4)();
        const invModelView = (0, linear_algebra_1.Mat4)();
        const invProjection = (0, linear_algebra_1.Mat4)();
        const modelViewProjection = (0, linear_algebra_1.Mat4)();
        const invModelViewProjection = (0, linear_algebra_1.Mat4)();
        const invHeadRotation = (0, linear_algebra_1.Mat4)();
        const modelViewEye = (0, linear_algebra_1.Mat4)();
        const invModelViewEye = (0, linear_algebra_1.Mat4)();
        const cameraDir = (0, linear_algebra_1.Vec3)();
        const cameraPosition = (0, linear_algebra_1.Vec3)();
        const cameraTarget = (0, linear_algebra_1.Vec3)();
        const cameraPlane = (0, plane3d_1.Plane3D)();
        const viewOffset = (0, linear_algebra_1.Vec2)();
        const frustum = (0, frustum3d_1.Frustum3D)();
        let modelScale = 1;
        const boundingSphere = (0, geometry_1.Sphere3D)();
        let currentFrame = (0, renderable_1.createFrame)();
        const ambientColor = (0, linear_algebra_1.Vec3)();
        linear_algebra_1.Vec3.scale(ambientColor, color_1.Color.toArrayNormalized(p.ambientColor, ambientColor, 0), p.ambientIntensity);
        const globalUniforms = {
            uDrawId: mol_util_1.ValueCell.create(0),
            uModel: mol_util_1.ValueCell.create(linear_algebra_1.Mat4.identity()),
            uView: mol_util_1.ValueCell.create(view),
            uInvView: mol_util_1.ValueCell.create(invView),
            uModelView: mol_util_1.ValueCell.create(modelView),
            uInvModelView: mol_util_1.ValueCell.create(invModelView),
            uInvProjection: mol_util_1.ValueCell.create(invProjection),
            uProjection: mol_util_1.ValueCell.create((0, linear_algebra_1.Mat4)()),
            uModelViewProjection: mol_util_1.ValueCell.create(modelViewProjection),
            uInvModelViewProjection: mol_util_1.ValueCell.create(invModelViewProjection),
            uHasHeadRotation: mol_util_1.ValueCell.create(false),
            uInvHeadRotation: mol_util_1.ValueCell.create(invHeadRotation),
            uHasEyeCamera: mol_util_1.ValueCell.create(false),
            uModelViewEye: mol_util_1.ValueCell.create(modelViewEye),
            uInvModelViewEye: mol_util_1.ValueCell.create(invModelViewEye),
            uIsAsymmetricProjection: mol_util_1.ValueCell.create(false),
            uIsOrtho: mol_util_1.ValueCell.create(1),
            uViewOffset: mol_util_1.ValueCell.create(viewOffset),
            uModelScale: mol_util_1.ValueCell.create(1),
            uPixelRatio: mol_util_1.ValueCell.create(ctx.pixelRatio),
            uViewport: mol_util_1.ValueCell.create(util_1.Viewport.toVec4((0, linear_algebra_1.Vec4)(), viewport)),
            uDrawingBufferSize: mol_util_1.ValueCell.create(drawingBufferSize),
            uCameraPosition: mol_util_1.ValueCell.create(cameraPosition),
            uCameraDir: mol_util_1.ValueCell.create(cameraDir),
            uCameraPlane: mol_util_1.ValueCell.create(plane3d_1.Plane3D.toArray(cameraPlane, (0, linear_algebra_1.Vec4)(), 0)),
            uNear: mol_util_1.ValueCell.create(1),
            uFar: mol_util_1.ValueCell.create(10000),
            uFog: mol_util_1.ValueCell.create(true),
            uFogNear: mol_util_1.ValueCell.create(1),
            uFogFar: mol_util_1.ValueCell.create(10000),
            uFogColor: mol_util_1.ValueCell.create(bgColor),
            uRenderMask: mol_util_1.ValueCell.create(0),
            uMarkingDepthTest: mol_util_1.ValueCell.create(false),
            uDepthBack: mol_util_1.ValueCell.create(false),
            uPickType: mol_util_1.ValueCell.create(PickType.None),
            uMarkingType: mol_util_1.ValueCell.create(MarkingType.None),
            uSolidInteriorPass: mol_util_1.ValueCell.create(0),
            uSolidInteriorClip: mol_util_1.ValueCell.create(-1),
            uTransparentBackground: mol_util_1.ValueCell.create(false),
            uLightDirection: mol_util_1.ValueCell.create(light.direction),
            uLightColor: mol_util_1.ValueCell.create(light.color),
            uAmbientColor: mol_util_1.ValueCell.create(ambientColor),
            uPickingAlphaThreshold: mol_util_1.ValueCell.create(p.pickingAlphaThreshold),
            uHighlightColor: mol_util_1.ValueCell.create(color_1.Color.toVec3Normalized((0, linear_algebra_1.Vec3)(), p.highlightColor)),
            uSelectColor: mol_util_1.ValueCell.create(color_1.Color.toVec3Normalized((0, linear_algebra_1.Vec3)(), p.selectColor)),
            uDimColor: mol_util_1.ValueCell.create(color_1.Color.toVec3Normalized((0, linear_algebra_1.Vec3)(), p.dimColor)),
            uHighlightStrength: mol_util_1.ValueCell.create(p.highlightStrength),
            uSelectStrength: mol_util_1.ValueCell.create(p.selectStrength),
            uDimStrength: mol_util_1.ValueCell.create(p.dimStrength),
            uMarkerPriority: mol_util_1.ValueCell.create(p.markerPriority),
            uMarkerAverage: mol_util_1.ValueCell.create(0),
            uXrayEdgeFalloff: mol_util_1.ValueCell.create(p.xrayEdgeFalloff),
            uCelSteps: mol_util_1.ValueCell.create(p.celSteps),
            uExposure: mol_util_1.ValueCell.create(p.exposure),
            uTime: mol_util_1.ValueCell.create(0),
            uEnableAnimation: mol_util_1.ValueCell.create(p.enableAnimation),
        };
        const globalUniformList = Object.entries(globalUniforms);
        let globalUniformsNeedUpdate = true;
        /** also sets `boundingSphere` to the scaled bounding sphere of `r` */
        const isVisible = (r, variant) => {
            if (r.state.disposed || !r.state.visible || (!r.state.pickable && variant === 'pick')) {
                return false;
            }
            if (!r.values.drawCount.ref.value) {
                return false;
            }
            geometry_1.Sphere3D.scaleNX(boundingSphere, r.values.boundingSphere.ref.value, modelScale);
            if (!frustum3d_1.Frustum3D.intersectsSphere3D(frustum, boundingSphere)) {
                return false;
            }
            const [minDistance, maxDistance] = r.values.uLod.ref.value;
            if (minDistance !== 0 || maxDistance !== 0) {
                const { center, radius } = boundingSphere;
                const d = plane3d_1.Plane3D.distanceToPoint(cameraPlane, center);
                if (d + radius < minDistance * modelScale)
                    return false;
                if (d - radius > maxDistance * modelScale)
                    return false;
            }
            if (modelScale === 1 && isOccluded !== null && isOccluded(boundingSphere)) {
                return false;
            }
            return true;
        };
        /** assumes `isVisible` returned true, which also set `boundingSphere` */
        const drawObject = (r, variant, flag) => {
            var _a, _b, _c, _d;
            const unscaled = modelScale === 1;
            if (unscaled) {
                const hasInstanceGrid = r.values.instanceGrid.ref.value.cellSize > 0;
                const hasMultipleInstances = r.values.uInstanceCount.ref.value > 1;
                if (hasInstanceGrid && (hasMultipleInstances || r.values.lodLevels)) {
                    r.cull(cameraPlane, frustum, isOccluded, ctx.stats, currentFrame);
                }
                else {
                    r.uncull();
                }
            }
            else {
                if (r.values.lodLevels) {
                    const { center, radius } = boundingSphere;
                    const d = plane3d_1.Plane3D.distanceToPoint(cameraPlane, center);
                    r.cullSimple(d, radius, modelScale);
                }
                else {
                    r.uncull();
                }
            }
            const program = r.getProgram(variant);
            if (state.currentProgramId !== program.id) {
                // console.log('new program')
                globalUniformsNeedUpdate = true;
                program.use();
            }
            if (globalUniformsNeedUpdate) {
                // console.log('globalUniformsNeedUpdate')
                program.setUniforms(globalUniformList);
                program.bindTextures(sharedTexturesList, 0);
                globalUniformsNeedUpdate = false;
            }
            if (r.values.dGeometryType.ref.value === 'directVolume') {
                if (variant !== 'color') {
                    return; // only color supported
                }
                // culling done in fragment shader
                state.disable(gl.CULL_FACE);
                state.frontFace(gl.CCW);
            }
            else if (flag === Flag.BlendedFront) {
                state.enable(gl.CULL_FACE);
                if ((_a = r.values.dFlipSided) === null || _a === void 0 ? void 0 : _a.ref.value) {
                    state.frontFace(gl.CW);
                    state.cullFace(gl.FRONT);
                }
                else {
                    state.frontFace(gl.CCW);
                    state.cullFace(gl.BACK);
                }
            }
            else if (flag === Flag.DepthBack) {
                state.disable(gl.CULL_FACE);
            }
            else if (flag === Flag.SolidInteriorMark || (flag === Flag.SolidInteriorFill && r.values.hasReflection.ref.value)) {
                // reflected instances flip the winding, so their exit faces are not back-facing
                state.disable(gl.CULL_FACE);
                state.frontFace(((_b = r.values.dFlipSided) === null || _b === void 0 ? void 0 : _b.ref.value) ? gl.CW : gl.CCW);
            }
            else if (flag === Flag.BlendedBack || flag === Flag.SolidInteriorFill) {
                state.enable(gl.CULL_FACE);
                if ((_c = r.values.dFlipSided) === null || _c === void 0 ? void 0 : _c.ref.value) {
                    state.frontFace(gl.CW);
                    state.cullFace(gl.BACK);
                }
                else {
                    state.frontFace(gl.CCW);
                    state.cullFace(gl.FRONT);
                }
            }
            else {
                if (r.values.uDoubleSided) {
                    if (r.values.uDoubleSided.ref.value || r.values.hasReflection.ref.value) {
                        state.disable(gl.CULL_FACE);
                    }
                    else {
                        state.enable(gl.CULL_FACE);
                    }
                }
                else {
                    // webgl default
                    state.disable(gl.CULL_FACE);
                }
                if ((_d = r.values.dFlipSided) === null || _d === void 0 ? void 0 : _d.ref.value) {
                    state.frontFace(gl.CW);
                    state.cullFace(gl.FRONT);
                }
                else {
                    // webgl default
                    state.frontFace(gl.CCW);
                    state.cullFace(gl.BACK);
                }
            }
            r.render(variant, sharedTexturesList.length);
        };
        const renderObject = (r, variant, flag) => {
            if (isVisible(r, variant))
                drawObject(r, variant, flag);
        };
        const solidInteriorCapSupported = !!extensions.fragDepth;
        const drawingBufferHasStencil = !!((_a = gl.getContextAttributes()) === null || _a === void 0 ? void 0 : _a.stencil);
        // offscreen targets used by the renderer are created with a stencil, the drawing buffer may lack one
        const canRenderSolidInteriorCaps = () => {
            return solidInteriorCapSupported && (drawingBufferHasStencil || gl.getParameter(gl.FRAMEBUFFER_BINDING) !== null);
        };
        const hasSolidInteriorCap = (r) => {
            var _a;
            const geomType = r.values.dGeometryType.ref.value;
            return solidInteriorCapSupported && (geomType === 'mesh' || geomType === 'textureMesh') && !!((_a = r.values.dSolidInterior) === null || _a === void 0 ? void 0 : _a.ref.value);
        };
        const setSolidInteriorPass = (r, variant, pass, clipIndex) => {
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uSolidInteriorPass, pass);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uSolidInteriorClip, clipIndex);
            const program = r.getProgram(variant);
            if (state.currentProgramId === program.id && !globalUniformsNeedUpdate) {
                program.uniform('uSolidInteriorPass', pass);
                program.uniform('uSolidInteriorClip', clipIndex);
            }
        };
        const renderSolidInteriorMark = (r, variant, clipIndex) => {
            gl.clear(gl.STENCIL_BUFFER_BIT);
            setSolidInteriorPass(r, variant, 2, clipIndex);
            state.colorMask(false, false, false, false);
            state.depthMask(false);
            state.disable(gl.DEPTH_TEST);
            state.stencilFunc(gl.ALWAYS, 0, 0xff);
            state.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
            state.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
            drawObject(r, variant, Flag.SolidInteriorMark);
        };
        const renderSolidInteriorFill = (r, variant, mode, clipIndex) => {
            const writeDepth = mode === 'opaque' || mode === 'back';
            setSolidInteriorPass(r, variant, 1, clipIndex);
            state.stencilFunc(gl.NOTEQUAL, 0, 0xff);
            if (mode === 'oit') {
                // the OIT depth attachment is otherwise unused: resolve the nearest back face, then only draw that one
                state.enable(gl.DEPTH_TEST);
                state.depthMask(true);
                state.clearDepth(1);
                gl.clear(gl.DEPTH_BUFFER_BIT);
                state.depthFunc(gl.LEQUAL);
                state.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
                drawObject(r, variant, Flag.SolidInteriorFill);
                state.depthFunc(gl.EQUAL);
                state.depthMask(false);
            }
            else {
                state.enable(gl.DEPTH_TEST);
                state.depthMask(writeDepth);
            }
            state.colorMask(true, true, true, true);
            state.stencilOp(gl.KEEP, gl.KEEP, writeDepth ? gl.KEEP : gl.ZERO);
            drawObject(r, variant, Flag.SolidInteriorFill);
            if (mode === 'oit')
                state.disable(gl.DEPTH_TEST);
        };
        const solidInteriorEye = (0, linear_algebra_1.Vec3)();
        const renderSolidInteriorCap = (r, variant, mode) => {
            if (!isVisible(r, variant))
                return;
            const back = mode === 'back';
            const near = globalUniforms.uNear.ref.value * 1.0001;
            if (!back && Math.abs(plane3d_1.Plane3D.distanceToPoint(cameraPlane, boundingSphere.center) - near) <= boundingSphere.radius) {
                renderSolidInteriorMark(r, variant, -1);
                renderSolidInteriorFill(r, variant, mode, -1);
            }
            const clipInfo = r.getClipInfo();
            if (clipInfo && clipInfo.capIndices.length > 0) {
                const { objects, planes, capIndices } = clipInfo;
                linear_algebra_1.Vec3.scale(solidInteriorEye, cameraPosition, 1 / modelScale);
                for (let j = 0, jl = capIndices.length; j < jl; ++j) {
                    const i = capIndices[j];
                    if (objects.type[i] === clip_1.Clip.Type.plane) {
                        const d = plane3d_1.Plane3D.distanceToPoint(planes[i], solidInteriorEye) * modelScale;
                        if (back ? d >= -1e-4 : d <= 1e-4)
                            continue;
                    }
                    renderSolidInteriorMark(r, variant, i);
                    renderSolidInteriorFill(r, variant, mode, i);
                }
            }
            setSolidInteriorPass(r, variant, 0, -1);
        };
        const beginSolidInteriorCaps = (mode) => {
            state.enable(gl.STENCIL_TEST);
            state.stencilMask(0xff);
            state.clearStencil(0);
            if (mode !== 'oit')
                state.depthFunc(mode === 'back' ? gl.GEQUAL : gl.LEQUAL);
        };
        const endSolidInteriorCaps = (mode) => {
            state.disable(gl.STENCIL_TEST);
            state.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
            state.depthFunc(mode === 'back' ? gl.GREATER : gl.LESS);
            state.frontFace(gl.CCW);
            state.cullFace(gl.BACK);
        };
        const renderSolidInteriorCaps = (renderables, check, variant, mode) => {
            if (!solidInteriorCapSupported)
                return;
            let hasCaps = false;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (!hasSolidInteriorCap(r) || !check(r))
                    continue;
                if (!hasCaps) {
                    if (!canRenderSolidInteriorCaps())
                        return;
                    if (debug_1.isTimingMode)
                        ctx.timer.mark('Renderer.renderSolidInteriorCaps');
                    beginSolidInteriorCaps(mode);
                    hasCaps = true;
                }
                renderSolidInteriorCap(r, variant, mode);
            }
            if (hasCaps) {
                endSolidInteriorCaps(mode);
                if (debug_1.isTimingMode)
                    ctx.timer.markEnd('Renderer.renderSolidInteriorCaps');
            }
        };
        const update = (camera, scene, frame) => {
            currentFrame = frame;
            mol_util_1.ValueCell.update(globalUniforms.uView, camera.view);
            mol_util_1.ValueCell.update(globalUniforms.uInvView, linear_algebra_1.Mat4.invert(invView, camera.view));
            mol_util_1.ValueCell.update(globalUniforms.uProjection, camera.projection);
            mol_util_1.ValueCell.update(globalUniforms.uInvProjection, linear_algebra_1.Mat4.invert(invProjection, camera.projection));
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uIsOrtho, camera.state.mode === 'orthographic' ? 1 : 0);
            mol_util_1.ValueCell.update(globalUniforms.uViewOffset, camera.viewOffset.enabled ? linear_algebra_1.Vec2.set(viewOffset, camera.viewOffset.offsetX * 16, camera.viewOffset.offsetY * 16) : linear_algebra_1.Vec2.set(viewOffset, 0, 0));
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uModelScale, camera.scale);
            mol_util_1.ValueCell.update(globalUniforms.uCameraPosition, linear_algebra_1.Mat4.getTranslation(cameraPosition, invView));
            linear_algebra_1.Vec3.scale(cameraTarget, camera.state.target, camera.scale);
            linear_algebra_1.Vec3.normalize(cameraDir, linear_algebra_1.Vec3.sub(cameraDir, cameraTarget, cameraPosition));
            mol_util_1.ValueCell.update(globalUniforms.uCameraDir, cameraDir);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uFar, camera.far);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uNear, camera.near);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uFog, camera.state.fog > 0);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uFogFar, camera.fogFar);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uFogNear, camera.fogNear);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uTransparentBackground, transparentBackground);
            frustum3d_1.Frustum3D.fromProjectionMatrix(frustum, camera.projectionView);
            plane3d_1.Plane3D.copy(cameraPlane, frustum[frustum3d_1.Frustum3D.PlaneIndex.Near]);
            cameraPlane.constant -= plane3d_1.Plane3D.distanceToPoint(cameraPlane, cameraPosition);
            mol_util_1.ValueCell.update(globalUniforms.uCameraPlane, plane3d_1.Plane3D.toArray(cameraPlane, globalUniforms.uCameraPlane.ref.value, 0));
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uMarkerAverage, scene.markerAverage);
            const hasHeadRotation = !linear_algebra_1.Mat4.isZero(camera.headRotation);
            if (hasHeadRotation) {
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uHasHeadRotation, true);
                mol_util_1.ValueCell.update(globalUniforms.uInvHeadRotation, linear_algebra_1.Mat4.invert(invHeadRotation, camera.headRotation));
                mol_util_1.ValueCell.update(globalUniforms.uLightDirection, getTransformedLightDirection(light, invHeadRotation));
            }
            else {
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uHasHeadRotation, false);
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uInvHeadRotation, linear_algebra_1.Mat4.id);
                mol_util_1.ValueCell.update(globalUniforms.uLightDirection, light.direction);
            }
            mol_util_1.ValueCell.update(globalUniforms.uIsAsymmetricProjection, camera.isAsymmetricProjection);
        };
        const updateInternal = (group, camera, depthTexture, renderMask, markingDepthTest) => {
            (0, array_1.arrayMapUpsert)(sharedTexturesList, 'tDepth', depthTexture || emptyDepthTexture);
            modelScale = camera.scale;
            mol_util_1.ValueCell.update(globalUniforms.uModel, linear_algebra_1.Mat4.scaleUniformly(model, group.view, modelScale));
            mol_util_1.ValueCell.update(globalUniforms.uModelView, linear_algebra_1.Mat4.mul(modelView, camera.view, model));
            mol_util_1.ValueCell.update(globalUniforms.uInvModelView, linear_algebra_1.Mat4.invert(invModelView, modelView));
            mol_util_1.ValueCell.update(globalUniforms.uModelViewProjection, linear_algebra_1.Mat4.mul(modelViewProjection, modelView, camera.projection));
            mol_util_1.ValueCell.update(globalUniforms.uInvModelViewProjection, linear_algebra_1.Mat4.invert(invModelViewProjection, modelViewProjection));
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uRenderMask, renderMask);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uMarkingDepthTest, markingDepthTest);
            const hasEyeCamera = !linear_algebra_1.Mat4.isZero(camera.viewEye);
            if (hasEyeCamera) {
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uHasEyeCamera, true);
                mol_util_1.ValueCell.update(globalUniforms.uModelViewEye, linear_algebra_1.Mat4.mul(modelViewEye, camera.viewEye, model));
                mol_util_1.ValueCell.update(globalUniforms.uInvModelViewEye, linear_algebra_1.Mat4.invert(invModelViewEye, modelViewEye));
            }
            else {
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uHasEyeCamera, false);
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uModelViewEye, linear_algebra_1.Mat4.id);
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uInvModelViewEye, linear_algebra_1.Mat4.id);
            }
            state.enable(gl.SCISSOR_TEST);
            state.colorMask(true, true, true, true);
            const { x, y, width, height } = viewport;
            state.viewport(x, y, width, height);
            state.scissor(x, y, width, height);
            globalUniformsNeedUpdate = true;
            state.currentRenderItemId = -1;
        };
        const checkOpaque = function (r) {
            var _a, _b, _c, _d;
            // uAlpha is updated in `r.render` so we need to recompute it here
            const alpha = (0, interpolate_1.clamp)(r.values.alpha.ref.value * r.state.alphaFactor, 0, 1);
            const xrayShaded = ((_a = r.values.dXrayShaded) === null || _a === void 0 ? void 0 : _a.ref.value) === 'on' || ((_b = r.values.dXrayShaded) === null || _b === void 0 ? void 0 : _b.ref.value) === 'inverted';
            return ((alpha === 1 &&
                r.values.transparencyAverage.ref.value !== 1 &&
                r.values.dGeometryType.ref.value !== 'directVolume' &&
                ((_c = r.values.dPointStyle) === null || _c === void 0 ? void 0 : _c.ref.value) !== 'fuzzy' &&
                !xrayShaded) || ((_d = r.values.dTransparentBackfaces) === null || _d === void 0 ? void 0 : _d.ref.value) === 'opaque');
        };
        const checkTransparent = function (r) {
            var _a, _b, _c;
            // uAlpha is updated in `r.render` so we need to recompute it here
            const alpha = (0, interpolate_1.clamp)(r.values.alpha.ref.value * r.state.alphaFactor, 0, 1);
            const xrayShaded = ((_a = r.values.dXrayShaded) === null || _a === void 0 ? void 0 : _a.ref.value) === 'on' || ((_b = r.values.dXrayShaded) === null || _b === void 0 ? void 0 : _b.ref.value) === 'inverted';
            return (alpha !== 0 && (alpha < 1 ||
                r.values.transparencyAverage.ref.value > 0 ||
                r.values.dGeometryType.ref.value === 'directVolume' ||
                ((_c = r.values.dPointStyle) === null || _c === void 0 ? void 0 : _c.ref.value) === 'fuzzy' ||
                r.values.dGeometryType.ref.value === 'text' ||
                r.values.dGeometryType.ref.value === 'image' ||
                xrayShaded));
        };
        const checkPickable = function (r) {
            return !r.state.colorOnly;
        };
        const checkMarkingDepth = function (r) {
            const alpha = (0, interpolate_1.clamp)(r.values.alpha.ref.value * r.state.alphaFactor, 0, 1);
            return alpha !== 0 && r.values.transparencyAverage.ref.value !== 1 && r.values.markerAverage.ref.value !== 1;
        };
        const checkMarkingMask = function (r) {
            return r.values.markerAverage.ref.value > 0;
        };
        const checkEmissive = function (r) {
            return (r.values.emissiveAverage.ref.value + r.values.uEmissive.ref.value) > 0;
        };
        /** caps are drawn from back faces, which transparent passes discard when `transparentBackfaces` is 'off' */
        const checkTransparentCap = function (r) {
            var _a;
            return checkTransparent(r) && ((_a = r.values.dTransparentBackfaces) === null || _a === void 0 ? void 0 : _a.ref.value) !== 'off';
        };
        const renderPick = (group, camera, variant, pickType) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderPick');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.All, false);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uPickType, pickType);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkPickable(r)) {
                    renderObject(r, variant, Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkPickable, variant, 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderPick');
        };
        const renderDepth = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderDepth');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.All, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                renderObject(renderables[i], 'depth', Flag.None);
            }
            renderSolidInteriorCaps(renderables, () => true, 'depth', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderDepth');
        };
        const renderDepthOpaque = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderDepthOpaque');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.Opaque, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkOpaque(r)) {
                    renderObject(r, 'depth', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkOpaque, 'depth', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderDepthOpaque');
        };
        const renderDepthOpaqueBack = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderDepthOpaqueBack');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            state.depthFunc(gl.GREATER);
            updateInternal(group, camera, null, Mask.Opaque, false);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uDepthBack, true);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkOpaque(r)) {
                    renderObject(r, 'depth', Flag.DepthBack);
                }
            }
            renderSolidInteriorCaps(renderables, checkOpaque, 'depth', 'back');
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uDepthBack, false);
            state.depthFunc(gl.LESS);
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderDepthOpaqueBack');
        };
        const renderDepthTransparent = (group, camera, depthTexture) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderDepthTransparent');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, depthTexture, Mask.Transparent, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkTransparent(r)) {
                    renderObject(r, 'depth', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkTransparentCap, 'depth', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderDepthTransparent');
        };
        const renderMarkingDepth = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderMarkingDepth');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.All, false);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uMarkingType, MarkingType.Depth);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkMarkingDepth(r)) {
                    renderObject(r, 'marking', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkMarkingDepth, 'marking', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderMarkingDepth');
        };
        const renderMarkingMask = (group, camera, depthTexture) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderMarkingMask');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, depthTexture, Mask.All, !!depthTexture);
            mol_util_1.ValueCell.updateIfChanged(globalUniforms.uMarkingType, MarkingType.Mask);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkMarkingMask(r)) {
                    renderObject(r, 'marking', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkMarkingMask, 'marking', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderMarkingMask');
        };
        const renderEmissiveOpaque = (group, camera, depthTexture, occludeWithOpaqueDepth) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderEmissiveOpaque');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            if (occludeWithOpaqueDepth) {
                // test against caller-attached opaque depth, read-only + LEQUAL so an emitter at its own depth still passes
                state.depthMask(false);
                state.depthFunc(gl.LEQUAL);
            }
            else {
                // packed depth: build own occluding depth from all opaque geometry
                state.depthMask(true);
            }
            // tDepth = front transparent depth+alpha; emissive shader dims emitters behind it
            updateInternal(group, camera, depthTexture, Mask.Opaque, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkOpaque(r) && (!occludeWithOpaqueDepth || checkEmissive(r))) {
                    renderObject(r, 'emissive', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, r => checkOpaque(r) && (!occludeWithOpaqueDepth || checkEmissive(r)), 'emissive', occludeWithOpaqueDepth ? 'blended' : 'opaque');
            if (occludeWithOpaqueDepth) {
                state.depthFunc(gl.LESS);
                state.depthMask(true);
            }
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderEmissiveOpaque');
        };
        const renderEmissiveTransparent = (group, camera, depthTexture) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderEmissiveTransparent');
            const blendMinMax = extensions.blendMinMax;
            state.enable(gl.BLEND);
            state.blendFunc(gl.ONE, gl.ONE);
            // MAX blend so overlapping faces don't accumulate; falls back to additive when unavailable.
            if (blendMinMax)
                state.blendEquation(blendMinMax.MAX);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(false);
            // tDepth = front transparent depth+alpha; emissive shader dims emitters behind it
            updateInternal(group, camera, depthTexture, Mask.Transparent, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkTransparent(r) && r.values.dGeometryType.ref.value !== 'directVolume' && checkEmissive(r)) {
                    renderObject(r, 'emissive', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, r => checkTransparentCap(r) && checkEmissive(r), 'emissive', 'blended');
            if (blendMinMax)
                state.blendEquation(gl.FUNC_ADD);
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderEmissiveTransparent');
        };
        const renderTracing = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderTracing');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.Opaque, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkOpaque(r)) {
                    renderObject(r, 'tracing', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkOpaque, 'tracing', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderTracing');
        };
        const renderBlended = (scene, camera) => {
            if (scene.hasOpaque) {
                renderOpaque(scene, camera);
            }
            if (scene.opacityAverage < 1) {
                renderBlendedTransparent(scene, camera);
            }
        };
        const renderOpaque = (group, camera) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderOpaque');
            state.disable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(true);
            updateInternal(group, camera, null, Mask.Opaque, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkOpaque(r)) {
                    renderObject(r, 'color', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkOpaque, 'color', 'opaque');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderOpaque');
        };
        const renderBlendedTransparent = (group, camera) => {
            var _a, _b;
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderBlendedTransparent');
            if (transparentBackground) {
                state.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            }
            else {
                state.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            }
            state.enable(gl.BLEND);
            state.enable(gl.DEPTH_TEST);
            state.depthMask(false);
            updateInternal(group, camera, null, Mask.Transparent, false);
            const renderCaps = canRenderSolidInteriorCaps();
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkTransparent(r)) {
                    if ((_a = r.values.uDoubleSided) === null || _a === void 0 ? void 0 : _a.ref.value) {
                        // render frontfaces and backfaces separately to avoid artefacts
                        if (((_b = r.values.dTransparentBackfaces) === null || _b === void 0 ? void 0 : _b.ref.value) !== 'opaque') {
                            renderObject(r, 'color', Flag.BlendedBack);
                        }
                        renderObject(r, 'color', Flag.BlendedFront);
                    }
                    else {
                        renderObject(r, 'color', Flag.None);
                    }
                    if (renderCaps && hasSolidInteriorCap(r) && checkTransparentCap(r)) {
                        beginSolidInteriorCaps('blended');
                        renderSolidInteriorCap(r, 'color', 'blended');
                        endSolidInteriorCaps('blended');
                    }
                }
            }
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderBlendedTransparent');
        };
        const renderVolume = (group, camera, depthTexture) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderVolume');
            state.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            state.enable(gl.BLEND);
            // depth test done manually in shader against `depthTexture`
            state.disable(gl.DEPTH_TEST);
            state.depthMask(false);
            updateInternal(group, camera, depthTexture, Mask.Transparent, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (r.values.dGeometryType.ref.value === 'directVolume') {
                    renderObject(r, 'color', Flag.None);
                }
            }
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderVolume');
        };
        const renderWboitTransparent = (group, camera, depthTexture) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderWboitTransparent');
            updateInternal(group, camera, depthTexture, Mask.Transparent, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkTransparent(r)) {
                    renderObject(r, 'color', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkTransparentCap, 'color', 'oit');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderWboitTransparent');
        };
        const renderDpoitTransparent = (group, camera, depthTexture, dpoitTextures) => {
            if (debug_1.isTimingMode)
                ctx.timer.mark('Renderer.renderDpoitTransparent');
            state.enable(gl.BLEND);
            (0, array_1.arrayMapUpsert)(sharedTexturesList, 'tDpoitDepth', dpoitTextures.depth);
            (0, array_1.arrayMapUpsert)(sharedTexturesList, 'tDpoitFrontColor', dpoitTextures.frontColor);
            (0, array_1.arrayMapUpsert)(sharedTexturesList, 'tDpoitBackColor', dpoitTextures.backColor);
            updateInternal(group, camera, depthTexture, Mask.Transparent, false);
            const { renderables } = group;
            for (let i = 0, il = renderables.length; i < il; ++i) {
                const r = renderables[i];
                if (checkTransparent(r)) {
                    renderObject(r, 'color', Flag.None);
                }
            }
            renderSolidInteriorCaps(renderables, checkTransparentCap, 'color', 'oit');
            if (debug_1.isTimingMode)
                ctx.timer.markEnd('Renderer.renderDpoitTransparent');
        };
        return {
            clear: (toBackgroundColor, ignoreTransparentBackground, forceToTransparency) => {
                state.enable(gl.SCISSOR_TEST);
                state.enable(gl.DEPTH_TEST);
                state.colorMask(true, true, true, true);
                state.depthMask(true);
                if (forceToTransparency || transparentBackground && !ignoreTransparentBackground) {
                    state.clearColor(0, 0, 0, 0);
                }
                else if (toBackgroundColor) {
                    state.clearColor(bgColor[0], bgColor[1], bgColor[2], 1);
                }
                else {
                    state.clearColor(1, 1, 1, 1);
                }
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            },
            clearDepth: (packed = false) => {
                state.enable(gl.SCISSOR_TEST);
                state.enable(gl.DEPTH_TEST);
                state.depthMask(true);
                if (packed) {
                    state.colorMask(true, true, true, true);
                    state.clearColor(1, 1, 1, 1);
                    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                }
                else {
                    gl.clear(gl.DEPTH_BUFFER_BIT);
                }
            },
            update,
            renderPick,
            renderDepth,
            renderDepthOpaque,
            renderDepthOpaqueBack,
            renderDepthTransparent,
            renderMarkingDepth,
            renderMarkingMask,
            renderEmissiveOpaque,
            renderEmissiveTransparent,
            renderTracing,
            renderBlended,
            renderOpaque,
            renderBlendedTransparent,
            renderVolume,
            renderWboitTransparent,
            renderDpoitTransparent,
            setTime: (time) => {
                mol_util_1.ValueCell.updateIfChanged(globalUniforms.uTime, time);
            },
            setProps: (props) => {
                if (props.backgroundColor !== undefined && props.backgroundColor !== p.backgroundColor) {
                    p.backgroundColor = props.backgroundColor;
                    color_1.Color.toVec3Normalized(bgColor, p.backgroundColor);
                    mol_util_1.ValueCell.update(globalUniforms.uFogColor, linear_algebra_1.Vec3.copy(globalUniforms.uFogColor.ref.value, bgColor));
                }
                if (props.pickingAlphaThreshold !== undefined && props.pickingAlphaThreshold !== p.pickingAlphaThreshold) {
                    p.pickingAlphaThreshold = props.pickingAlphaThreshold;
                    mol_util_1.ValueCell.update(globalUniforms.uPickingAlphaThreshold, p.pickingAlphaThreshold);
                }
                if (props.colorMarker !== undefined && props.colorMarker !== p.colorMarker) {
                    p.colorMarker = props.colorMarker;
                }
                if (props.highlightColor !== undefined && props.highlightColor !== p.highlightColor) {
                    p.highlightColor = props.highlightColor;
                    mol_util_1.ValueCell.update(globalUniforms.uHighlightColor, color_1.Color.toVec3Normalized(globalUniforms.uHighlightColor.ref.value, p.highlightColor));
                }
                if (props.selectColor !== undefined && props.selectColor !== p.selectColor) {
                    p.selectColor = props.selectColor;
                    mol_util_1.ValueCell.update(globalUniforms.uSelectColor, color_1.Color.toVec3Normalized(globalUniforms.uSelectColor.ref.value, p.selectColor));
                }
                if (props.dimColor !== undefined && props.dimColor !== p.dimColor) {
                    p.dimColor = props.dimColor;
                    mol_util_1.ValueCell.update(globalUniforms.uDimColor, color_1.Color.toVec3Normalized(globalUniforms.uDimColor.ref.value, p.dimColor));
                }
                if (props.highlightStrength !== undefined && props.highlightStrength !== p.highlightStrength) {
                    p.highlightStrength = props.highlightStrength;
                    mol_util_1.ValueCell.update(globalUniforms.uHighlightStrength, p.highlightStrength);
                }
                if (props.selectStrength !== undefined && props.selectStrength !== p.selectStrength) {
                    p.selectStrength = props.selectStrength;
                    mol_util_1.ValueCell.update(globalUniforms.uSelectStrength, p.selectStrength);
                }
                if (props.dimStrength !== undefined && props.dimStrength !== p.dimStrength) {
                    p.dimStrength = props.dimStrength;
                    mol_util_1.ValueCell.update(globalUniforms.uDimStrength, p.dimStrength);
                }
                if (props.markerPriority !== undefined && props.markerPriority !== p.markerPriority) {
                    p.markerPriority = props.markerPriority;
                    mol_util_1.ValueCell.update(globalUniforms.uMarkerPriority, p.markerPriority);
                }
                if (props.xrayEdgeFalloff !== undefined && props.xrayEdgeFalloff !== p.xrayEdgeFalloff) {
                    p.xrayEdgeFalloff = props.xrayEdgeFalloff;
                    mol_util_1.ValueCell.update(globalUniforms.uXrayEdgeFalloff, p.xrayEdgeFalloff);
                }
                if (props.celSteps !== undefined && props.celSteps !== p.celSteps) {
                    p.celSteps = props.celSteps;
                    mol_util_1.ValueCell.update(globalUniforms.uCelSteps, p.celSteps);
                }
                if (props.exposure !== undefined && props.exposure !== p.exposure) {
                    p.exposure = props.exposure;
                    mol_util_1.ValueCell.update(globalUniforms.uExposure, p.exposure);
                }
                if (props.light !== undefined && !(0, mol_util_1.deepEqual)(props.light, p.light)) {
                    p.light = props.light;
                    Object.assign(light, getLight(props.light, light));
                    mol_util_1.ValueCell.update(globalUniforms.uLightDirection, light.direction);
                    mol_util_1.ValueCell.update(globalUniforms.uLightColor, light.color);
                }
                if (props.ambientColor !== undefined && props.ambientColor !== p.ambientColor) {
                    p.ambientColor = props.ambientColor;
                    linear_algebra_1.Vec3.scale(ambientColor, color_1.Color.toArrayNormalized(p.ambientColor, ambientColor, 0), p.ambientIntensity);
                    mol_util_1.ValueCell.update(globalUniforms.uAmbientColor, ambientColor);
                }
                if (props.ambientIntensity !== undefined && props.ambientIntensity !== p.ambientIntensity) {
                    p.ambientIntensity = props.ambientIntensity;
                    linear_algebra_1.Vec3.scale(ambientColor, color_1.Color.toArrayNormalized(p.ambientColor, ambientColor, 0), p.ambientIntensity);
                    mol_util_1.ValueCell.update(globalUniforms.uAmbientColor, ambientColor);
                }
                if (props.enableAnimation !== undefined && props.enableAnimation !== p.enableAnimation) {
                    p.enableAnimation = props.enableAnimation;
                    mol_util_1.ValueCell.update(globalUniforms.uEnableAnimation, p.enableAnimation);
                }
            },
            setViewport: (x, y, width, height) => {
                state.viewport(x, y, width, height);
                state.scissor(x, y, width, height);
                if (x !== viewport.x || y !== viewport.y || width !== viewport.width || height !== viewport.height) {
                    util_1.Viewport.set(viewport, x, y, width, height);
                    mol_util_1.ValueCell.update(globalUniforms.uViewport, linear_algebra_1.Vec4.set(globalUniforms.uViewport.ref.value, x, y, width, height));
                }
            },
            setTransparentBackground: (value) => {
                transparentBackground = value;
            },
            setDrawingBufferSize: (width, height) => {
                if (width !== drawingBufferSize[0] || height !== drawingBufferSize[1]) {
                    mol_util_1.ValueCell.update(globalUniforms.uDrawingBufferSize, linear_algebra_1.Vec2.set(drawingBufferSize, width, height));
                }
            },
            setPixelRatio: (value) => {
                mol_util_1.ValueCell.update(globalUniforms.uPixelRatio, value);
            },
            setOcclusionTest: (f) => {
                isOccluded = f;
            },
            props: p,
            get stats() {
                return {
                    programCount: ctx.stats.resourceCounts.program,
                    shaderCount: ctx.stats.resourceCounts.shader,
                    attributeCount: ctx.stats.resourceCounts.attribute,
                    elementsCount: ctx.stats.resourceCounts.elements,
                    framebufferCount: ctx.stats.resourceCounts.framebuffer,
                    renderbufferCount: ctx.stats.resourceCounts.renderbuffer,
                    textureCount: ctx.stats.resourceCounts.texture,
                    vertexArrayCount: ctx.stats.resourceCounts.vertexArray,
                    drawCount: stats.drawCount,
                    instanceCount: stats.instanceCount,
                    instancedDrawCount: stats.instancedDrawCount,
                };
            },
            get light() {
                return light;
            },
            get ambientColor() {
                return globalUniforms.uAmbientColor.ref.value;
            },
            dispose: () => {
                // TODO
            }
        };
    }
    Renderer.create = create;
})(Renderer || (exports.Renderer = Renderer = {}));
