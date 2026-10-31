/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Primitive } from './primitive.js';
export declare const DefaultStarProps: {
    pointCount: number;
    outerRadius: number;
    innerRadius: number;
    thickness: number;
    perforated: boolean;
};
export type StarProps = Partial<typeof DefaultStarProps>;
export declare function Star(props?: StarProps): Primitive;
