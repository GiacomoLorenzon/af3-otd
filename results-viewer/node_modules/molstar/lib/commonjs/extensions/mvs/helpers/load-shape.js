"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.shapeRepresentationProps = shapeRepresentationProps;
exports.shapeTransforms = shapeTransforms;
const linear_algebra_1 = require("../../../mol-math/linear-algebra.js");
const load_helpers_1 = require("../load-helpers.js");
const tree_schema_1 = require("../tree/generic/tree-schema.js");
const mvs_tree_1 = require("../tree/mvs/mvs-tree.js");
const utils_1 = require("./utils.js");
/** Color for a `shape` node, taken from its `color` children (last one wins), as `volume` does. */
function shapeColor(node) {
    var _a;
    const children = (0, tree_schema_1.getChildren)(node).filter(c => c.kind === 'color');
    const color = children.length > 0 ? children[children.length - 1].params.color : mvs_tree_1.DefaultColor;
    return (_a = (0, utils_1.decodeColor)(color)) !== null && _a !== void 0 ? _a : (0, utils_1.decodeColor)(mvs_tree_1.DefaultColor);
}
/** Create params for the shape representation of a `shape` node.
 *
 * These are the params of the format's own shape provider (`createVtpShapeParams` and friends), so
 * an MVS-loaded shape is the same state object as one opened through the UI and keeps the full
 * interactive coloring controls. Every value MVS controls is supplied explicitly -- in particular
 * `colorTheme`/`coloring` is always set, never left to the provider's file-derived default, so the
 * same MVSJ renders the same way regardless of which arrays the resource happens to contain. */
function shapeRepresentationProps(node, format) {
    var _a, _b, _c, _d, _e, _f;
    const custom = ((_a = node.custom) !== null && _a !== void 0 ? _a : {});
    const base = {
        alpha: (0, load_helpers_1.alphaForNode)(node),
        clip: (0, load_helpers_1.clippingForNode)(node),
        // Mesh-level rendering params follow the same custom-prop convention as `primitives`.
        ...custom.molstar_mesh_params,
    };
    const color = shapeColor(node);
    if (format === 'vtp') {
        const colorTheme = custom.vtp_attribute
            ? {
                name: 'attribute',
                params: {
                    name: `${(_b = custom.vtp_attribute_source) !== null && _b !== void 0 ? _b : 'point'}:${custom.vtp_attribute}`,
                    // Setting `colorTheme` replaces the whole mapped value, so every param of the
                    // group must be supplied -- an omitted `colors` would be undefined rather than
                    // falling back to the provider's default.
                    colors: (_c = custom.vtp_palette) !== null && _c !== void 0 ? _c : 'viridis',
                    domain: custom.vtp_domain
                        ? { name: 'custom', params: custom.vtp_domain }
                        : { name: 'auto', params: { symmetric: false } },
                },
            }
            : { name: 'uniform', params: { color } };
        return { ...base, colorTheme };
    }
    if (format === 'ply') {
        const mode = (_d = custom.ply_coloring) !== null && _d !== void 0 ? _d : 'uniform';
        if (mode === 'uniform') {
            // PLY's uniform group also carries saturation/lightness modifiers; MVS pins them to 0
            // so the rendered color is exactly the one the file asked for.
            return { ...base, coloring: { name: 'uniform', params: { color, saturation: 0, lightness: 0 } } };
        }
        // The property names are part of the provider's params, and PLY convention is red/green/blue.
        // Pinning them keeps the result independent of what the provider happens to auto-detect;
        // a file using other names renders grey rather than picking something arbitrary.
        return { ...base, coloring: { name: mode, params: { red: 'red', green: 'green', blue: 'blue' } } };
    }
    const objMode = (_e = custom.obj_coloring) !== null && _e !== void 0 ? _e : 'uniform';
    if (objMode === 'vertex') {
        return { ...base, coloring: { name: 'vertex', params: {} } };
    }
    if (objMode === 'custom') {
        const colors = {};
        for (const [name, c] of Object.entries((_f = custom.obj_material_colors) !== null && _f !== void 0 ? _f : {})) {
            const decoded = (0, utils_1.decodeColor)(c);
            if (decoded !== undefined)
                colors[name] = decoded;
        }
        return { ...base, coloring: { name: 'custom', params: colors } };
    }
    return { ...base, coloring: { name: 'uniform', params: { color } } };
}
/** Build a single matrix from a `transform`/`instance` node's params. */
function matrixFromTransformNode(params) {
    if (params.matrix)
        return linear_algebra_1.Mat4.fromArray((0, linear_algebra_1.Mat4)(), params.matrix, 0);
    if (params.rotation_center) {
        // `rotation_center` needs a transformer that can resolve it against the transformed
        // object (`TransformStructureConformation`'s `components` variant). Shapes carry a plain
        // matrix array instead, so there is nothing to resolve it against. Fail loudly rather
        // than quietly rotating about the origin.
        throw new Error(`'rotation_center' is not supported on 'transform'/'instance' nodes under a 'shape' node; bake the centering into 'matrix' instead.`);
    }
    return (0, load_helpers_1.transformFromRotationTranslation)(params.rotation, params.translation);
}
/** Compose the `transform` and `instance` children of a `shape` node into instance matrices.
 * There is no transformer for shapes, so instead of applying a transform node the matrices are
 * folded into the Shape's own `transforms` array: one entry per instance, each premultiplied by
 * the accumulated `transform` matrix. */
function shapeTransforms(node) {
    let transform;
    for (const child of (0, tree_schema_1.getChildren)(node)) {
        if (child.kind !== 'transform')
            continue;
        const m = matrixFromTransformNode(child.params);
        transform = transform ? linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), m, transform) : m;
    }
    const instances = (0, tree_schema_1.getChildren)(node).filter(c => c.kind === 'instance');
    if (instances.length === 0)
        return transform ? [transform] : undefined;
    return instances.map(i => {
        const m = matrixFromTransformNode(i.params);
        return transform ? linear_algebra_1.Mat4.mul((0, linear_algebra_1.Mat4)(), m, transform) : m;
    });
}
