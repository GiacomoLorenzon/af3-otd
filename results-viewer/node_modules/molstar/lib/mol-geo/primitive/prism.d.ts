/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Cage } from './cage.js';
import { Primitive } from './primitive.js';
export declare const DefaultPrismProps: {
    height: number;
    topCap: boolean;
    bottomCap: boolean;
    sides: boolean;
};
export type PrismProps = Partial<typeof DefaultPrismProps>;
/**
 * Create a prism with a base of 3 or more points
 */
export declare function Prism(points: ArrayLike<number>, props?: PrismProps): Primitive;
export declare function PolygonalPrism(n: number, options?: {
    shifted?: boolean;
    subset?: 'sides' | 'caps';
}): Primitive;
/**
 * Create a prism cage
 */
export declare function PrismCage(points: ArrayLike<number>, height?: number): Cage;
export declare function DiamondPrismCage(): Cage;
export declare function PentagonalPrismCage(): Cage;
export declare function HexagonalPrismCage(): Cage;
