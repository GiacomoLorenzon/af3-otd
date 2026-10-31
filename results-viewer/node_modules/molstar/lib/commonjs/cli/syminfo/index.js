#!/usr/bin/env node
"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
const tslib_1 = require("tslib");
const argparse = tslib_1.__importStar(require("argparse"));
const fs = tslib_1.__importStar(require("fs"));
const path = tslib_1.__importStar(require("path"));
const parse_1 = require("./util/parse.js");
const generate_1 = require("./util/generate.js");
const DATA_PATH = path.resolve(__dirname, '../../../../data/sym/syminfo.lib');
const SYMINFO_TS_PATH = path.resolve(__dirname, '../../../../src/mol-math/geometry/spacegroup/syminfo.ts');
const SYMINFO_LIB_SPEC_TS_PATH = path.resolve(__dirname, '../../../../src/mol-math/geometry/spacegroup/_spec/syminfo.lib.ts');
const parser = new argparse.ArgumentParser({
    add_help: true,
    description: 'Generate mol* spacegroup data from CCP4 syminfo.lib (data/sym/syminfo.lib)'
});
parser.add_argument('--dataPath', '-d', { default: DATA_PATH, help: 'Path to the raw syminfo.lib text' });
parser.add_argument('--out', '-o', { default: SYMINFO_TS_PATH, help: 'Output path for src/mol-math/geometry/spacegroup/syminfo.ts (RawSpacegroupData)' });
parser.add_argument('--outSpec', '-os', { default: SYMINFO_LIB_SPEC_TS_PATH, help: 'Output path for _spec/syminfo.lib.ts (the SyminfoEntry[] regression oracle)' });
function run() {
    const args = parser.parse_args();
    const raw = fs.readFileSync(args.dataPath, 'utf8');
    const entries = (0, parse_1.parseSyminfoLib)(raw);
    console.log(`parsed ${entries.length} settings from '${args.dataPath}'`);
    fs.writeFileSync(args.out, (0, generate_1.generateSpacegroupSyminfoTs)(entries));
    console.log(`wrote '${args.out}'`);
    fs.writeFileSync(args.outSpec, (0, generate_1.generateSyminfoLibSpecTs)(entries));
    console.log(`wrote '${args.outSpec}'`);
}
run();
