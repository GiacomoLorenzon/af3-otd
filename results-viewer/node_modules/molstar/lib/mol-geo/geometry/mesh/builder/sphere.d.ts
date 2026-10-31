/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Vec3 } from '../../../../mol-math/linear-algebra.js';
import { Primitive } from '../../../primitive/primitive.js';
import { MeshBuilder } from '../mesh-builder.js';
export declare function getSphere(detail: number): Primitive;
export declare function getSphereSubset(detail: number, subset: 'ring' | 'caps'): Primitive;
export declare function addSphere(state: MeshBuilder.State, center: Vec3, radius: number, detail: number): void;
export declare function addSphereSubset(state: MeshBuilder.State, center: Vec3, radius: number, detail: number, subset: 'ring' | 'caps'): void;
