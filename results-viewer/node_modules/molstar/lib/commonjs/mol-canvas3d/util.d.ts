/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Renderer } from '../mol-gl/renderer.js';
import { Frame } from '../mol-gl/renderable.js';
import { Scene } from '../mol-gl/scene.js';
import { Camera, ICamera } from './camera.js';
import { StereoCamera } from './camera/stereo.js';
import { Helper } from './helper/helper.js';
export type RenderContext<C extends ICamera | StereoCamera = Camera | StereoCamera> = {
    renderer: Renderer;
    camera: C;
    scene: Scene;
    helper: Helper;
    frame: Frame;
};
/** Set canvas size taking `devicePixelRatio` into account */
export declare function setCanvasSize(canvas: HTMLCanvasElement, width: number, height: number, scale?: number): void;
/** Resize canvas to container element taking `devicePixelRatio` into account */
export declare function resizeCanvas(canvas: HTMLCanvasElement, container: HTMLElement, scale?: number): void;
export declare function canvasToBlob(canvas: HTMLCanvasElement, type?: string, quality?: any): Promise<Blob>;
