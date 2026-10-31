"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.structureTargetUseImpostor = structureTargetUseImpostor;
exports.getSizeScale = getSizeScale;
exports.getStructureTargetSizeTheme = getStructureTargetSizeTheme;
exports.createStructureTargetGeometry = createStructureTargetGeometry;
exports.createStructureTargetSizes = createStructureTargetSizes;
exports.structureTargetGeometryPropsChanged = structureTargetGeometryPropsChanged;
exports.structureTargetMustRecreate = structureTargetMustRecreate;
exports.structureTargetSizeFactorChanged = structureTargetSizeFactorChanged;
const size_data_1 = require("../../../../mol-geo/geometry/size-data.js");
const location_1 = require("../../../../mol-model/location.js");
const structure_1 = require("../../../../mol-model/structure.js");
const physical_1 = require("../../../../mol-theme/size/physical.js");
const common_1 = require("../../../structure/visual/util/common.js");
const element_1 = require("../../../structure/visual/util/element.js");
function structureTargetUseImpostor(props, webgl) {
    return props.type !== 'blob-surface' && props.tryUseImpostor && (0, common_1.checkSphereImpostorSupport)(webgl);
}
/** The scale a size theme contributes to the target's own radii. */
function getSizeScale(theme) {
    const scale = theme.size.props.scale;
    return typeof scale === 'number' ? scale : 1;
}
/**
 * The size theme applied to the elements of a target structure. The representation's size theme
 * assigns sizes to particles, not to the elements of their targets, so only its scale is used;
 * a uniform size theme however overrides the physical radii.
 */
function getStructureTargetSizeTheme(theme) {
    return theme.size.granularity === 'uniform'
        ? theme.size
        : (0, physical_1.PhysicalSizeTheme)({}, { scale: getSizeScale(theme) });
}
/** Elements of a target structure are never filtered, the target is rendered as given. */
const ElementProps = {
    ignoreHydrogens: false,
    ignoreHydrogensVariant: 'all',
    traceOnly: false,
};
/** Build the geometry for a structure target: impostor spheres or a sphere mesh. */
function createStructureTargetGeometry(ctx, structure, theme, props, webgl, existing) {
    const elementTheme = { color: theme.color, size: getStructureTargetSizeTheme(theme) };
    if (structureTargetUseImpostor(props, webgl)) {
        // Radii are supplied as size data (see `createStructureTargetSizes`), the geometry only holds centers.
        return (0, element_1.createStructureElementSphereImpostor)(ctx, structure, elementTheme, {
            ...ElementProps, sizeFactor: props.sizeFactor,
        }, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'spheres' ? existing : undefined);
    }
    else {
        // Meshes carry no size data, so the effective radius has to be baked into the vertices.
        return (0, element_1.createStructureElementSphereMesh)(ctx, structure, elementTheme, {
            ...ElementProps, sizeFactor: props.sizeFactor, detail: props.detail,
        }, (existing === null || existing === void 0 ? void 0 : existing.kind) === 'mesh' ? existing : undefined);
    }
}
/**
 * Per-element sizes of a structure target come from the physical (vdW/coarse) radii of its
 * elements; a uniform size theme overrides them, any other theme only contributes its scale.
 */
function createStructureTargetSizes(structure, theme, sizeData) {
    if (theme.size.granularity === 'uniform') {
        return (0, size_data_1.createValueSize)(theme.size.size(location_1.NullLocation), sizeData);
    }
    const scale = getSizeScale(theme);
    const size = (location) => {
        if (!structure_1.StructureElement.Location.is(location))
            return scale;
        return (0, physical_1.getPhysicalRadius)(location.unit, location.element) * scale;
    };
    return (0, size_data_1.createGroupSize)(element_1.ElementIterator.fromStructure(structure), size, sizeData);
}
/** Whether the sphere geometry must be rebuilt because relevant props changed. */
function structureTargetGeometryPropsChanged(oldProps, newProps, webgl) {
    if (structureTargetUseImpostor(newProps, webgl))
        return false;
    return newProps.sizeFactor !== oldProps.sizeFactor || newProps.detail !== oldProps.detail;
}
/** Whether toggling impostor usage requires recreating the render object (geometry kind changes). */
function structureTargetMustRecreate(oldProps, newProps) {
    return oldProps.type !== newProps.type || oldProps.tryUseImpostor !== newProps.tryUseImpostor;
}
/** Whether the impostor sphere size factor changed (impostor spheres carry size as a uniform). */
function structureTargetSizeFactorChanged(oldProps, newProps, webgl) {
    return structureTargetUseImpostor(newProps, webgl) && newProps.sizeFactor !== oldProps.sizeFactor;
}
