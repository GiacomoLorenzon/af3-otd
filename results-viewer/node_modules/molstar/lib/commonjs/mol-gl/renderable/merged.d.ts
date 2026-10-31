/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { SegmentValues, GlobalDefines, RenderableValues, BaseValues } from './schema.js';
import { Transparency } from '../webgl/render-item.js';
import { WebGLContext } from '../webgl/context.js';
import { Renderable, RenderableState } from '../renderable.js';
export type MergeableValues = RenderableValues & BaseValues;
export declare const MergedTypes: readonly ["spheres", "mesh", "cylinders", "lines", "points"];
export type MergedType = typeof MergedTypes[number];
export declare function isMergeableType(type: string): type is MergedType;
/**
 * Signature of everything that must be equal across members sharing a merged
 * render item: define values, granularity resolution, and lod configuration.
 *
 * Note: `lodLevels[j]`'s `scale` (index 4) is intentionally excluded - it is
 * data-dependent per member (see `Spheres.getLodLevelsValue`, based on that
 * member's own sphere count), not part of the user-configured lod preset
 * (only min/max/overlap are). Per-member scales are instead carried in the
 * `aSegmentLod` per-instance attribute (see `createMergedValues`) and
 * selected in the shader via `uLodLevel`, so they never need to match here.
 */
export declare function getMergeKey(values: MergeableValues): string;
export declare function canMergeValues(type: string, members: readonly MergeableValues[]): boolean;
export type MergedSegments = {
    count: number;
    /** first instance (into the merged instanced attributes) per segment */
    instanceBases: number[];
    /** instance count per segment */
    instanceCounts: number[];
    /** first vertex (into the merged geometry) per segment */
    vertexBases: number[];
    /** byte offset (into the merged element buffer) per segment */
    elementOffsets: number[];
};
export type Merged = {
    readonly type: MergedType;
    readonly values: MergeableValues & SegmentValues;
    readonly segments: MergedSegments;
    /** sync merged values with member values, returns true if the layout changed */
    sync: () => boolean;
};
export declare function createMergedValues(type: MergedType, members: readonly MergeableValues[]): Merged;
export declare function MergedRenderable(ctx: WebGLContext, id: number, merged: Merged, members: readonly MergeableValues[], state: RenderableState, materialId: number, transparency: Transparency, globals: GlobalDefines): Renderable<MergeableValues & SegmentValues>;
