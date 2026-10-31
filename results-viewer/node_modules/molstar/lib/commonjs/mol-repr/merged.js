"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergeRenderObjectsByType = mergeRenderObjectsByType;
exports.pickMergedLoci = pickMergedLoci;
const render_object_1 = require("../mol-gl/render-object.js");
const base_1 = require("../mol-geo/geometry/base.js");
const loci_1 = require("../mol-model/loci.js");
/**
 * Groups `entries` by `renderObject.type` and merges each group of >= 2 mergeable
 * render objects into one shared render item, when `renderMerged` resolves to true
 * for the group's size. Reuses `prevMergedByType`'s entry for a group whose member
 * ids are unchanged, instead of rebuilding a merged render object every update.
 *
 * Clears and refills `renderObjects` with the merged and any left-over unmerged
 * render objects. Returns the new by-type map, to pass as `prevMergedByType` next time.
 */
function mergeRenderObjectsByType(entries, renderMerged, prevMergedByType, renderObjects) {
    renderObjects.length = 0;
    const nextMerged = new Map();
    const consumed = new Set();
    if (renderMerged !== false) {
        const byType = new Map();
        for (const e of entries) {
            const group = byType.get(e.renderObject.type);
            if (group)
                group.push(e);
            else
                byType.set(e.renderObject.type, [e]);
        }
        byType.forEach((group, type) => {
            if (group.length < 2 || !(0, base_1.resolveRenderMerged)(renderMerged, group.length))
                return;
            if (!(0, render_object_1.canMergeRenderObjects)(group.map(e => e.renderObject)))
                return;
            const key = group.map(e => e.renderObject.id).join(',');
            const prev = prevMergedByType.get(type);
            const entry = prev && prev.key === key ? prev : {
                object: (0, render_object_1.createMergedRenderObject)(group.map(e => e.renderObject)),
                visuals: group.map(e => e.visual),
                key,
            };
            nextMerged.set(type, entry);
            renderObjects.push(entry.object);
            for (const e of group)
                consumed.add(e.renderObject);
        });
    }
    for (const e of entries) {
        if (!consumed.has(e.renderObject))
            renderObjects.push(e.renderObject);
    }
    return nextMerged;
}
/**
 * Resolves a `pickingId` that may target a merged render object: finds the
 * `MergedEntry` whose object id matches, translates the global instance id to
 * the owning member's index and local instance id, and delegates to `resolve`.
 * Returns undefined when `pickingId` does not target any currently merged
 * object, letting the caller fall back to per-visual picking.
 */
function pickMergedLoci(mergedByType, pickingId, resolve) {
    let loci;
    mergedByType.forEach(({ object, visuals }) => {
        if (loci !== undefined || pickingId.objectId !== object.id)
            return;
        const { segments } = object.merged;
        const { instanceId } = pickingId;
        for (let i = 0, il = segments.count; i < il; ++i) {
            const base = segments.instanceBases[i];
            if (instanceId >= base && instanceId < base + segments.instanceCounts[i]) {
                loci = resolve(visuals[i], i, instanceId - base, object);
                return;
            }
        }
        loci = loci_1.EmptyLoci;
    });
    return loci;
}
