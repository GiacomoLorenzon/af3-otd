/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Áron Samuel Kovács <aron.kovacs@mail.muni.cz>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
import { WebGLContext } from '../../mol-gl/webgl/context.js';
import { RenderTarget } from '../../mol-gl/webgl/render-target.js';
import { Renderer } from '../../mol-gl/renderer.js';
import { Scene } from '../../mol-gl/scene.js';
import { Texture } from '../../mol-gl/webgl/texture.js';
import { ICamera } from '../camera.js';
import { WboitPass } from './wboit.js';
import { DpoitPass } from './dpoit.js';
import { AntialiasingPass, PostprocessingPass, PostprocessingProps } from './postprocessing.js';
import { MarkingPass, MarkingProps, MarkingShading } from './marking.js';
import { AssetManager } from '../../mol-util/assets.js';
import { DofPass } from './dof.js';
import { RenderContext } from '../util.js';
type Props = {
    postprocessing: PostprocessingProps;
    marking: MarkingProps;
    transparentBackground: boolean;
    dpoitIterations: number;
};
type TransparencyMode = 'wboit' | 'dpoit' | 'blended';
export declare class DrawPass {
    private webgl;
    private readonly drawTarget;
    readonly colorTarget: RenderTarget;
    readonly transparentColorTarget: RenderTarget;
    readonly depthTextureTransparent: Texture;
    readonly depthTextureOpaque: Texture;
    readonly packedDepth: boolean;
    readonly depthTargetTransparent: RenderTarget;
    private depthTargetOpaque;
    private copyFbo;
    readonly wboit: WboitPass;
    readonly dpoit: DpoitPass;
    readonly marking: MarkingPass;
    readonly postprocessing: PostprocessingPass;
    private readonly ssaoShading;
    readonly antialiasing: AntialiasingPass;
    readonly dof: DofPass;
    private transparencyMode;
    setTransparency(transparency: 'wboit' | 'dpoit' | 'blended'): void;
    get transparency(): TransparencyMode;
    constructor(webgl: WebGLContext, assetManager: AssetManager, width: number, height: number, transparency: 'wboit' | 'dpoit' | 'blended');
    getByteCount(): number;
    reset(): void;
    setSize(width: number, height: number): void;
    renderEmissiveBloom(renderer: Renderer, camera: ICamera, scene: Scene, transparency: boolean): void;
    private _renderBloom;
    private _renderDpoit;
    private _renderWboit;
    private _renderBlended;
    private _render;
    private _renderHelpers;
    /** Returns the target the finished image ended up in, or undefined when it went to the drawing buffer. */
    private _renderOutput;
    private copyToDrawingBuffer;
    render(ctx: RenderContext, props: Props, toDrawingBuffer: boolean, skipMarking?: boolean): void;
    private isTransparentBackground;
    /** shading of the last render that marking tint and dim keep, or null if there is none */
    getMarkingShading(postprocessingProps: PostprocessingProps): MarkingShading | null;
    getColorTarget(postprocessingProps: PostprocessingProps): RenderTarget;
}
export {};
