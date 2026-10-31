"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseRelionStar = parseRelionStar;
exports.getRelionStarTomogramNames = getRelionStarTomogramNames;
exports.getRelionStarMicrographNames = getRelionStarMicrographNames;
const schema_1 = require("../cif/schema.js");
const result_1 = require("../result.js");
const db_1 = require("../../../mol-data/db.js");
const schema_2 = require("./schema.js");
const CoordinateFieldAliases = [
    'rlnCenteredCoordinateXAngst',
    'rlnCenteredCoordinateXAngstrom',
    'rlnCoordinateX',
    'wrpCoordinateX1',
];
function hasCoordinateFields(block) {
    return CoordinateFieldAliases.some(name => !!block.categories[name]);
}
function findParticlesBlock(file) {
    let fallback;
    for (const block of file.blocks) {
        if (!hasCoordinateFields(block))
            continue;
        if (!fallback)
            fallback = block;
        if (block.header.toLowerCase().includes('particle'))
            return block;
    }
    return fallback;
}
function findOpticsBlock(file) {
    for (const block of file.blocks) {
        if (block.header.toLowerCase().includes('optics'))
            return block;
    }
}
function parseRelionStar(file) {
    const particleBlock = findParticlesBlock(file);
    if (!particleBlock) {
        return result_1.ReaderResult.error('No RELION particle data block with coordinates was found.');
    }
    const opticsBlock = findOpticsBlock(file);
    const particles = (0, schema_1.toDatabase)(schema_2.RelionStar_Schema, particleBlock, schema_2.RelionStar_Aliases).particles;
    const optics = opticsBlock
        ? (0, schema_1.toDatabase)(schema_2.RelionStar_Schema, opticsBlock, schema_2.RelionStar_Aliases).optics
        : undefined;
    return result_1.ReaderResult.success({
        source: file,
        particleBlock,
        opticsBlock,
        particles,
        optics,
    });
}
function getRelionStarTomogramNames(file) {
    const result = parseRelionStar(file);
    if (result.isError)
        return [];
    const tomoName = result.result.particles.rlnTomoName;
    if (!tomoName.isDefined)
        return [];
    const tomograms = new Set();
    for (let row = 0, n = tomoName.rowCount; row < n; ++row) {
        if (tomoName.valueKind(row) !== db_1.Column.ValueKinds.Present)
            continue;
        const v = tomoName.value(row);
        if (v)
            tomograms.add(v);
    }
    return Array.from(tomograms).sort();
}
function getRelionStarMicrographNames(file) {
    const result = parseRelionStar(file);
    if (result.isError)
        return [];
    const micrographName = result.result.particles.rlnMicrographName;
    if (!micrographName.isDefined)
        return [];
    const micrographs = new Set();
    for (let row = 0, n = micrographName.rowCount; row < n; ++row) {
        if (micrographName.valueKind(row) !== db_1.Column.ValueKinds.Present)
            continue;
        const v = micrographName.value(row);
        if (v)
            micrographs.add(v);
    }
    return Array.from(micrographs).sort();
}
