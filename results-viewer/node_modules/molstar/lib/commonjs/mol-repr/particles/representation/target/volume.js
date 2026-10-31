"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.volumeTargetUseImpostor = volumeTargetUseImpostor;
exports.createVolumeTargetGeometry = createVolumeTargetGeometry;
exports.volumeTargetGeometryPropsChanged = volumeTargetGeometryPropsChanged;
exports.volumeTargetMustRecreate = volumeTargetMustRecreate;
exports.volumeTargetSizeFactorChanged = volumeTargetSizeFactorChanged;
const volume_1 = require("../../../../mol-model/volume.js");
const isosurface_1 = require("../../../volume/isosurface.js");
const dot_1 = require("../../../volume/dot.js");
const common_1 = require("../../../structure/visual/util/common.js");
function volumeTargetUseImpostor(props, webgl) {
    return props.tryUseImpostor && (0, common_1.checkSphereImpostorSupport)(webgl);
}
/**
 * The geometry for a volume target is either an isosurface mesh of the volume, built on the CPU
 * (the GPU/texture-mesh variant cannot be instanced), or a dot per above-threshold cell. It is
 * instanced at each particle position.
 */
function createVolumeTargetGeometry(ctx, volume, theme, props, webgl, existing) {
    if (props.type === 'dot') {
        const dotProps = props;
        return volumeTargetUseImpostor(props, webgl)
            ? (0, dot_1.createVolumeSphereImpostor)(ctx, volume, 0, theme, dotProps, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'spheres' ? existing : undefined)
            : (0, dot_1.createVolumeSphereMesh)(ctx, volume, 0, theme, dotProps, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined);
    }
    return (0, isosurface_1.createVolumeIsosurfaceMesh)(ctx, volume, 0, theme, props, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined);
}
/** Whether the volume geometry must be rebuilt because relevant props changed. */
function volumeTargetGeometryPropsChanged(volume, oldProps, newProps, webgl) {
    if (!volume_1.Volume.IsoValue.areSame(oldProps.isoValue, newProps.isoValue, volume.grid.stats))
        return true;
    if (newProps.type === 'dot') {
        return (newProps.perturbPositions !== oldProps.perturbPositions ||
            (!volumeTargetUseImpostor(newProps, webgl) && (newProps.sizeFactor !== oldProps.sizeFactor ||
                newProps.detail !== oldProps.detail)));
    }
    return newProps.wrap !== oldProps.wrap || newProps.floodfill !== oldProps.floodfill;
}
/** Whether switching the geometry kind requires recreating the render object. */
function volumeTargetMustRecreate(oldProps, newProps) {
    return oldProps.type !== newProps.type || oldProps.tryUseImpostor !== newProps.tryUseImpostor;
}
/** Whether the impostor dot size factor changed (impostor spheres carry size as a uniform). */
function volumeTargetSizeFactorChanged(oldProps, newProps, webgl) {
    return newProps.type === 'dot' && volumeTargetUseImpostor(newProps, webgl) && newProps.sizeFactor !== oldProps.sizeFactor;
}
