/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { idFactory } from '../mol-util/id-factory.js';
import { DirectVolumeRenderable } from './renderable/direct-volume.js';
import { MeshRenderable } from './renderable/mesh.js';
import { PointsRenderable } from './renderable/points.js';
import { LinesRenderable } from './renderable/lines.js';
import { SpheresRenderable } from './renderable/spheres.js';
import { TextRenderable } from './renderable/text.js';
import { TextureMeshRenderable } from './renderable/texture-mesh.js';
import { ImageRenderable } from './renderable/image.js';
import { CylindersRenderable } from './renderable/cylinders.js';
import { assertUnreachable } from '../mol-util/type-helpers.js';
import { canMergeValues, createMergedValues, isMergeableType, MergedRenderable } from './renderable/merged.js';
const getNextId = idFactory(0, 0x7FFFFFFF);
export const getNextMaterialId = idFactory(0, 0x7FFFFFFF);
//
export function createRenderObject(type, values, state, materialId) {
    return { id: getNextId(), type, values, state, materialId };
}
export function isMergedRenderObject(o) {
    return 'members' in o;
}
export function canMergeRenderObjects(members) {
    if (members.length < 2)
        return false;
    const { type, materialId } = members[0];
    if (!isMergeableType(type))
        return false;
    for (const m of members) {
        if (m.type !== type)
            return false;
        if (m.materialId !== materialId)
            return false;
    }
    if (!canMergeValues(type, members.map(m => m.values)))
        return false;
    return true;
}
/**
 * Creates a merged render object from member render objects, assumes
 * `canMergeRenderObjects(members)`. Shares the state of the first member.
 */
export function createMergedRenderObject(members) {
    if (!isMergeableType(members[0].type))
        throw new Error(`unsupported merged render object type '${members[0].type}'`);
    const merged = createMergedValues(members[0].type, members.map(m => m.values));
    return { id: getNextId(), type: members[0].type, values: merged.values, state: members[0].state, materialId: members[0].materialId, members, merged };
}
export function createRenderable(ctx, o, transparency, globals) {
    if (isMergedRenderObject(o)) {
        return MergedRenderable(ctx, o.id, o.merged, o.members.map(m => m.values), o.state, o.materialId, transparency, globals);
    }
    switch (o.type) {
        case 'mesh': return MeshRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'points': return PointsRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'spheres': return SpheresRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'cylinders': return CylindersRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'text': return TextRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'lines': return LinesRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'direct-volume': return DirectVolumeRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'image': return ImageRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
        case 'texture-mesh': return TextureMeshRenderable(ctx, o.id, o.values, o.state, o.materialId, transparency, globals);
    }
    assertUnreachable(o.type);
}
