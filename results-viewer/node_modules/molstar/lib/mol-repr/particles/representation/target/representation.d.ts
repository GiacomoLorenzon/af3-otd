/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Representation, RepresentationContext, RepresentationParamsGetter, RepresentationProvider } from '../../../representation.js';
import { ParticleList } from '../../../../mol-model/particles/particle-list.js';
import { ParticleTargetRepresentationParams, ParticleTargetRepresentationProps } from './common.js';
export { ParticleTargetRepresentationParams };
export type { ParticleTargetRepresentationProps };
export interface ParticleTargetRepresentation extends Representation<ParticleList, ParticleTargetRepresentationParams> {
}
export type ParticleTargetRepresentationProvider<Id extends string = string> = RepresentationProvider<ParticleList, ParticleTargetRepresentationParams, Representation.State, Id>;
export declare function ParticleTargetRepresentation(ctx: RepresentationContext, getParams: RepresentationParamsGetter<ParticleList, ParticleTargetRepresentationParams>): ParticleTargetRepresentation;
export declare const ParticleTargetRepresentationProvider: ParticleTargetRepresentationProvider;
