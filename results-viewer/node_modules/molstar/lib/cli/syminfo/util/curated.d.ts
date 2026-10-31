/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
/**
 * Independently-crafted (comma-free) names/Hall symbols for the 268
 * CCP4-numbered spacegroup settings, keyed by CCP4-style spacegroup number.
 * Kept EXACTLY as the original hand-written `SpacegroupData` table (predating
 * `syminfo.lib` support) so `operatorsFromHall` keeps producing
 * byte-identical results for these - NOT sourced from `syminfo.lib`'s own
 * (sometimes comma-form) fields. `[0]` is the deliberately-curated canonical
 * name (does not always match `syminfo.lib`'s own `symbol old`/`xHM`
 * ordering, e.g. `4005` prefers the short `'I 2'` over the longer `'I 1 2 1'`).
 */
export declare const CuratedBySpacegroupNumber: {
    [spacegroupNumber: number]: readonly [names: readonly string[], hall: string];
};
