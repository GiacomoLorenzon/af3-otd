/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ParticleList } from '../../mol-model/particles/particle-list.js';
import { Loci as ModelLoci } from '../../mol-model/loci.js';
import { Representation, RepresentationProvider, RepresentationContext, RepresentationParamsGetter } from '../representation.js';
import { WebGLContext } from '../../mol-gl/webgl/context.js';
import { ParticleVisual, ParticleParams } from './visual.js';
export interface ParticleRepresentation<P extends PD.Params = PD.Params> extends Representation<ParticleList, P> {
}
export type ParticleRepresentationProvider<P extends PD.Params, Id extends string = string> = RepresentationProvider<ParticleList, P, Representation.State, Id>;
export declare function ParticleRepresentationProvider<P extends PD.Params, Id extends string>(p: ParticleRepresentationProvider<P, Id>): ParticleRepresentationProvider<P, Id>;
export declare function ParticleRepresentation<P extends ParticleParams>(label: string, ctx: RepresentationContext, getParams: RepresentationParamsGetter<ParticleList, P>, visualCtor: (materialId: number, particles: ParticleList, props: PD.Values<P>, webgl?: WebGLContext) => ParticleVisual<P>, getLoci: (particles: ParticleList, props: PD.Values<P>) => ModelLoci): ParticleRepresentation<P>;
