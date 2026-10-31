"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleRepresentationRegistry = void 0;
const object_1 = require("../../mol-util/object.js");
const representation_1 = require("../representation.js");
const orientation_1 = require("./representation/orientation.js");
const spacefill_1 = require("./representation/spacefill.js");
const fibers_1 = require("./representation/fibers.js");
const representation_2 = require("./representation/target/representation.js");
class ParticleRepresentationRegistry extends representation_1.RepresentationRegistry {
    constructor() {
        super();
        (0, object_1.objectForEach)(ParticleRepresentationRegistry.BuiltIn, (p, k) => {
            if (p.name !== k)
                throw new Error(`Fix BuiltInParticleRepresentations to have matching names. ${p.name} ${k}`);
            this.add(p);
        });
    }
}
exports.ParticleRepresentationRegistry = ParticleRepresentationRegistry;
(function (ParticleRepresentationRegistry) {
    ParticleRepresentationRegistry.BuiltIn = {
        'spacefill': spacefill_1.SpacefillParticlesRepresentationProvider,
        'orientation': orientation_1.OrientationParticlesRepresentationProvider,
        'fibers': fibers_1.FibersRepresentationProvider,
        'target': representation_2.ParticleTargetRepresentationProvider,
    };
})(ParticleRepresentationRegistry || (exports.ParticleRepresentationRegistry = ParticleRepresentationRegistry = {}));
