/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Primitive } from './primitive.js';
/** Calculate vertex count for subdived icosahedron */
export declare function sphereVertexCount(detail: number): number;
/** Create sphere by subdividing an icosahedron */
export declare function Sphere(detail: number, options?: {
    subset: 'ring' | 'caps' | undefined;
}): Primitive;
