/**
 * Copyright (c) 2017-2023 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 */
import { arrayFind } from '../../../../mol-data/util.js';
import { Spacegroup } from '../../../../mol-math/geometry.js';
import { ModelSymmetry } from '../../../../mol-model-formats/structure/property/symmetry.js';
export class Assembly {
    get operatorGroups() {
        if (this._operators)
            return this._operators;
        this._operators = this.operatorsProvider();
        return this._operators;
    }
    constructor(id, details, operatorsProvider) {
        this.operatorsProvider = operatorsProvider;
        this.id = id;
        this.details = details;
    }
}
(function (Assembly) {
    function create(id, details, operatorsProvider) {
        return new Assembly(id, details, operatorsProvider);
    }
    Assembly.create = create;
})(Assembly || (Assembly = {}));
var Symmetry;
(function (Symmetry) {
    Symmetry.Default = { assemblies: [], spacegroup: Spacegroup.ZeroP1, isNonStandardCrystalFrame: false };
    function findAssembly(model, id) {
        const _id = id.toLocaleLowerCase();
        const symmetry = ModelSymmetry.Provider.get(model);
        return symmetry ? arrayFind(symmetry.assemblies, a => a.id.toLowerCase() === _id) : undefined;
    }
    Symmetry.findAssembly = findAssembly;
})(Symmetry || (Symmetry = {}));
export { Symmetry };
