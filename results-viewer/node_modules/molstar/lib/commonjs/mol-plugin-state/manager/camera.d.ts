/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Ke Ma <mark.ma@rcsb.org>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Camera } from '../../mol-canvas3d/camera.js';
import { TransitionTrajectory } from '../../mol-canvas3d/camera/transition-functions.js';
import { Canvas3DCameraResetOptions } from '../../mol-canvas3d/canvas3d.js';
import { GraphicsRenderObject } from '../../mol-gl/render-object.js';
import { EasingFunction } from '../../mol-math/easing.js';
import { Sphere3D } from '../../mol-math/geometry.js';
import { Vec3 } from '../../mol-math/linear-algebra/3d/vec3.js';
import { PrincipalAxes } from '../../mol-math/linear-algebra/matrix/principal-axes.js';
import { Loci } from '../../mol-model/loci.js';
import { Structure } from '../../mol-model/structure.js';
import { PluginContext } from '../../mol-plugin/context.js';
import { PluginState } from '../../mol-plugin/state.js';
export declare const DefaultCameraFocusOptions: {
    minRadius: number;
    extraRadius: number;
    durationMs: number;
    zoomOut: boolean;
    zoomOutOptions: {
        durationFactor: number;
    };
    easing: EasingFunction;
    trajectory: TransitionTrajectory;
};
export declare const DefaultCameraFocusLociOptions: {
    optimizeDirection: boolean;
    optimizeDirectionUp: "current" | "default" | Vec3;
    minRadius: number;
    extraRadius: number;
    durationMs: number;
    zoomOut: boolean;
    zoomOutOptions: {
        durationFactor: number;
    };
    easing: EasingFunction;
    trajectory: TransitionTrajectory;
};
export type CameraFocusOptions = typeof DefaultCameraFocusOptions;
export type CameraFocusLociOptions = typeof DefaultCameraFocusLociOptions;
export type TransitionOptions = Pick<Canvas3DCameraResetOptions, 'easing' | 'trajectory'>;
export declare class CameraManager {
    readonly plugin: PluginContext;
    private boundaryHelper;
    private transformedLoci;
    focusRenderObjects(objects?: ReadonlyArray<GraphicsRenderObject>, options?: Partial<CameraFocusOptions>): void;
    private getFocusSphere;
    private getFocusLociOptimized;
    private getFocusLociBase;
    focusLoci(loci: Loci | Loci[], options?: Partial<CameraFocusLociOptions>): void;
    focusSpheres<T>(xs: ReadonlyArray<T>, sphere: (t: T) => Sphere3D | undefined, options?: Partial<CameraFocusOptions> & {
        principalAxes?: PrincipalAxes;
        positionToFlip?: Vec3;
    }): void;
    private getFocusSphereSnapshot;
    private focusSnapshot;
    focusSphere(sphere: Sphere3D, options?: Partial<CameraFocusOptions> & {
        principalAxes?: PrincipalAxes;
        positionToFlip?: Vec3;
    }): void;
    /** Focus on a set of plugin state object cells (if `options.targets` is non-empty) or on the whole scene (if `options.targets` is empty). */
    focusObject(options: PluginState.SnapshotFocusInfo & {
        minRadius?: number;
        durationMs?: number;
    } & TransitionOptions): void;
    /** Align PCA axes of `structures` (default: all loaded structures) to the screen axes. */
    orientAxes(structures?: Structure[], durationMs?: number, transitionOptions?: TransitionOptions): void;
    /** Align Cartesian axes to the screen axes (X right, Y up). */
    resetAxes(durationMs?: number, transitionOptions?: TransitionOptions): void;
    setSnapshot(snapshot: Partial<Camera.Snapshot>, durationMs?: number, transitionOptions?: TransitionOptions): void;
    reset(snapshot?: Partial<Camera.Snapshot>, durationMs?: number, transitionOptions?: TransitionOptions): void;
    constructor(plugin: PluginContext);
}
