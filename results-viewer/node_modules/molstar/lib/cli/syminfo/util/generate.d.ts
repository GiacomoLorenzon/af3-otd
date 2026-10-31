/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { SyminfoEntry } from './parse.js';
export interface RawEntry {
    readonly itaNumber: number;
    readonly ccp4Number: number;
    readonly names: readonly string[];
    readonly hall: string;
    readonly basisop: string;
}
/**
 * Merges parsed `syminfo.lib` entries with the independently-crafted
 * (comma-free) Hall symbols/names for the 268 CCP4-numbered settings (see
 * `./curated`), so `operatorsFromHall` keeps producing byte-identical
 * results for those. `names`/`hall` for the rest come straight from
 * `syminfo.lib` (`symbol old`/`xHM`/`Hall`).
 */
export declare function buildRawEntries(entries: readonly SyminfoEntry[]): RawEntry[];
/** Generates `src/mol-math/geometry/spacegroup/syminfo.ts` (`RawSpacegroupData`). */
export declare function generateSpacegroupSyminfoTs(entries: readonly SyminfoEntry[]): string;
/**
 * Generates `src/mol-math/geometry/spacegroup/_spec/syminfo.lib.ts`.
 */
export declare function generateSyminfoLibSpecTs(entries: readonly SyminfoEntry[]): string;
