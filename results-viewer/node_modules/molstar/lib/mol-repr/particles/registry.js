/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { objectForEach } from '../../mol-util/object.js';
import { RepresentationRegistry } from '../representation.js';
import { OrientationParticlesRepresentationProvider } from './representation/orientation.js';
import { SpacefillParticlesRepresentationProvider } from './representation/spacefill.js';
import { FibersRepresentationProvider } from './representation/fibers.js';
import { ParticleTargetRepresentationProvider } from './representation/target/representation.js';
export class ParticleRepresentationRegistry extends RepresentationRegistry {
    constructor() {
        super();
        objectForEach(ParticleRepresentationRegistry.BuiltIn, (p, k) => {
            if (p.name !== k)
                throw new Error(`Fix BuiltInParticleRepresentations to have matching names. ${p.name} ${k}`);
            this.add(p);
        });
    }
}
(function (ParticleRepresentationRegistry) {
    ParticleRepresentationRegistry.BuiltIn = {
        'spacefill': SpacefillParticlesRepresentationProvider,
        'orientation': OrientationParticlesRepresentationProvider,
        'fibers': FibersRepresentationProvider,
        'target': ParticleTargetRepresentationProvider,
    };
})(ParticleRepresentationRegistry || (ParticleRepresentationRegistry = {}));
