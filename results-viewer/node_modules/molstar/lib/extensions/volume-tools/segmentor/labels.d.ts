/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { Volume } from '../../../mol-model/volume.js';
import { BodyId, BodyInfo, LabelStore } from './types.js';
/** Accessor for the `LabelStore` attached to a volume (pattern of `Volume.Segmentation`). */
export declare const BodyLabels: {
    get(volume: Volume): LabelStore | undefined;
    set(volume: Volume, store: LabelStore): void;
    /** Returns the existing store or attaches a fresh, all-unassigned one. */
    ensure(volume: Volume): LabelStore;
    bump(store: LabelStore): void;
    clear(volume: Volume): void;
    getBody(store: LabelStore, id: BodyId): BodyInfo | undefined;
};
