/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { GraphicsRenderObject, MergedGraphicsRenderObject } from '../mol-gl/render-object.js';
import { RenderMergedValue } from '../mol-geo/geometry/base.js';
import { PickingId } from '../mol-geo/geometry/picking.js';
import { Loci } from '../mol-model/loci.js';
/** One visual and its renderObject, ready to be grouped/merged by `mergeRenderObjectsByType`. */
export type MergeableEntry<V> = {
    visual: V;
    renderObject: GraphicsRenderObject;
};
/** A currently-merged group of render objects, keyed by their shared geometry type. */
export type MergedEntry<V> = {
    object: MergedGraphicsRenderObject;
    visuals: V[];
    key: string;
};
/**
 * Groups `entries` by `renderObject.type` and merges each group of >= 2 mergeable
 * render objects into one shared render item, when `renderMerged` resolves to true
 * for the group's size. Reuses `prevMergedByType`'s entry for a group whose member
 * ids are unchanged, instead of rebuilding a merged render object every update.
 *
 * Clears and refills `renderObjects` with the merged and any left-over unmerged
 * render objects. Returns the new by-type map, to pass as `prevMergedByType` next time.
 */
export declare function mergeRenderObjectsByType<V>(entries: readonly MergeableEntry<V>[], renderMerged: RenderMergedValue, prevMergedByType: ReadonlyMap<string, MergedEntry<V>>, renderObjects: GraphicsRenderObject[]): Map<string, MergedEntry<V>>;
/**
 * Resolves a `pickingId` that may target a merged render object: finds the
 * `MergedEntry` whose object id matches, translates the global instance id to
 * the owning member's index and local instance id, and delegates to `resolve`.
 * Returns undefined when `pickingId` does not target any currently merged
 * object, letting the caller fall back to per-visual picking.
 */
export declare function pickMergedLoci<V>(mergedByType: ReadonlyMap<string, MergedEntry<V>>, pickingId: PickingId, resolve: (visual: V, index: number, localInstanceId: number, object: MergedGraphicsRenderObject) => Loci): Loci | undefined;
