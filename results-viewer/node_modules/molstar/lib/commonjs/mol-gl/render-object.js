"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getNextMaterialId = void 0;
exports.createRenderObject = createRenderObject;
exports.isMergedRenderObject = isMergedRenderObject;
exports.canMergeRenderObjects = canMergeRenderObjects;
exports.createMergedRenderObject = createMergedRenderObject;
exports.createRenderable = createRenderable;
const id_factory_1 = require("../mol-util/id-factory.js");
const direct_volume_1 = require("./renderable/direct-volume.js");
const mesh_1 = require("./renderable/mesh.js");
const points_1 = require("./renderable/points.js");
const lines_1 = require("./renderable/lines.js");
const spheres_1 = require("./renderable/spheres.js");
const text_1 = require("./renderable/text.js");
const texture_mesh_1 = require("./renderable/texture-mesh.js");
const image_1 = require("./renderable/image.js");
const cylinders_1 = require("./renderable/cylinders.js");
const type_helpers_1 = require("../mol-util/type-helpers.js");
const merged_1 = require("./renderable/merged.js");
const getNextId = (0, id_factory_1.idFactory)(0, 0x7FFFFFFF);
exports.getNextMaterialId = (0, id_factory_1.idFactory)(0, 0x7FFFFFFF);
//
function createRenderObject(type, values, state, materialId) {
    return { id: getNextId(), type, values, state, materialId };
}
function isMergedRenderObject(o) {
    return 'members' in o;
}
function canMergeRenderObjects(members) {
    if (members.length < 2)
        return false;
    const { type, materialId } = members[0];
    if (!(0, merged_1.isMergeableType)(type))
        return false;
    for (const m of members) {
        if (m.type !== type)
            return false;
        if (m.materialId !== materialId)
            return false;
    }
    if (!(0, merged_1.canMergeValues)(type, members.map(m => m.values)))
        return false;
    return true;
}
/**
 * Creates a merged render object from member render objects, assumes
 * `canMergeRenderObjects(members)`. Shares the state of the first member.
 */
function createMergedRenderObject(members) {
    if (!(0, merged_1.isMergeableType)(members[0].type))
        throw new Error(`unsupported merged render object type '${members[0].type}'`);
    const merged = (0, merged_1.createMergedValues)(members[0].type, members.map(m => m.values));
    return { id: getNextId(), type: members[0].type, values: merged.values, state: members[0].state, materialId: members[0].materialId, members, merged };
}
function createRenderable(ctx, o, transparency, globals) {
    if (isMergedRenderObject(o)) {
        return (0, merged_1.MergedRenderable)(ctx, o.id, o.merged, o.members.map(m => m.values), o.state, o.materialId, transparency, globals);
    }
    switch (o.type) {
        case 'mesh': return (0, mesh_1.MeshRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'points': return (0, points_1.PointsRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'spheres': return (0, spheres_1.SpheresRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'cylinders': return (0, cylinders_1.CylindersRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'text': return (0, text_1.TextRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'lines': return (0, lines_1.LinesRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'direct-volume': return (0, direct_volume_1.DirectVolumeRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'image': return (0, image_1.ImageRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'texture-mesh': return (0, texture_mesh_1.TextureMeshRenderable)(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
    }
    (0, type_helpers_1.assertUnreachable)(o.type);
}
