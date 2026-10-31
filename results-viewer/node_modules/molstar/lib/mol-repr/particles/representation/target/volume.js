/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Volume } from '../../../../mol-model/volume.js';
import { createVolumeIsosurfaceMesh } from '../../../volume/isosurface.js';
import { createVolumeSphereImpostor, createVolumeSphereMesh } from '../../../volume/dot.js';
import { checkSphereImpostorSupport } from '../../../structure/visual/util/common.js';
export function volumeTargetUseImpostor(props, webgl) {
    return props.tryUseImpostor && checkSphereImpostorSupport(webgl);
}
/**
 * The geometry for a volume target is either an isosurface mesh of the volume, built on the CPU
 * (the GPU/texture-mesh variant cannot be instanced), or a dot per above-threshold cell. It is
 * instanced at each particle position.
 */
export function createVolumeTargetGeometry(ctx, volume, theme, props, webgl, existing) {
    if (props.type === 'dot') {
        const dotProps = props;
        return volumeTargetUseImpostor(props, webgl)
            ? createVolumeSphereImpostor(ctx, volume, 0, theme, dotProps, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'spheres' ? existing : undefined)
            : createVolumeSphereMesh(ctx, volume, 0, theme, dotProps, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined);
    }
    return createVolumeIsosurfaceMesh(ctx, volume, 0, theme, props, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined);
}
/** Whether the volume geometry must be rebuilt because relevant props changed. */
export function volumeTargetGeometryPropsChanged(volume, oldProps, newProps, webgl) {
    if (!Volume.IsoValue.areSame(oldProps.isoValue, newProps.isoValue, volume.grid.stats))
        return true;
    if (newProps.type === 'dot') {
        return (newProps.perturbPositions !== oldProps.perturbPositions ||
            (!volumeTargetUseImpostor(newProps, webgl) && (newProps.sizeFactor !== oldProps.sizeFactor ||
                newProps.detail !== oldProps.detail)));
    }
    return newProps.wrap !== oldProps.wrap || newProps.floodfill !== oldProps.floodfill;
}
/** Whether switching the geometry kind requires recreating the render object. */
export function volumeTargetMustRecreate(oldProps, newProps) {
    return oldProps.type !== newProps.type || oldProps.tryUseImpostor !== newProps.tryUseImpostor;
}
/** Whether the impostor dot size factor changed (impostor spheres carry size as a uniform). */
export function volumeTargetSizeFactorChanged(oldProps, newProps, webgl) {
    return newProps.type === 'dot' && volumeTargetUseImpostor(newProps, webgl) && newProps.sizeFactor !== oldProps.sizeFactor;
}
