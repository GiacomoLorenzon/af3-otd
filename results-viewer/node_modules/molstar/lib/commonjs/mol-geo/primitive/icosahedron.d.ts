/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Primitive } from './primitive.js';
import { Cage } from './cage.js';
export declare function Icosahedron(options?: {
    subset: 'ring' | 'caps' | undefined;
}): Primitive;
export declare function IcosahedronCage(): Cage;
