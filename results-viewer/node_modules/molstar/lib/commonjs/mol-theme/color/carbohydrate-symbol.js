"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CarbohydrateSymbolColorThemeProvider = exports.CarbohydrateSymbolColorThemeParams = void 0;
exports.getCarbohydrateSymbolColorThemeParams = getCarbohydrateSymbolColorThemeParams;
exports.CarbohydrateSymbolColorTheme = CarbohydrateSymbolColorTheme;
const structure_1 = require("../../mol-model/structure.js");
const constants_1 = require("../../mol-model/structure/structure/carbohydrates/constants.js");
const color_1 = require("../../mol-util/color/index.js");
const legend_1 = require("../../mol-util/legend.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const categories_1 = require("./categories.js");
const DefaultColor = (0, color_1.Color)(0xCCCCCC);
const Description = 'Assigns colors according to the Symbol Nomenclature for Glycans (SNFG).';
exports.CarbohydrateSymbolColorThemeParams = {};
function getCarbohydrateSymbolColorThemeParams(ctx) {
    return exports.CarbohydrateSymbolColorThemeParams; // TODO return copy
}
function CarbohydrateSymbolColorTheme(ctx, props) {
    let color;
    if (ctx.structure) {
        const { elements, getElementIndices } = ctx.structure.carbohydrates;
        const getColor = (unit, index, isSecondary) => {
            if (!structure_1.Unit.isAtomic(unit))
                return DefaultColor;
            const carbs = getElementIndices(unit, index);
            if (carbs.length === 0)
                return DefaultColor;
            const component = elements[carbs[0]].component;
            if (isSecondary && (0, constants_1.isSaccharideShapeDivided)(component.type)) {
                return constants_1.SaccharideColors.Secondary;
            }
            else {
                return component.color;
            }
        };
        color = (location, isSecondary) => {
            if (structure_1.StructureElement.Location.is(location)) {
                return getColor(location.unit, location.element, isSecondary);
            }
            else if (structure_1.Bond.isLocation(location)) {
                return getColor(location.aUnit, location.aUnit.elements[location.aIndex], isSecondary);
            }
            return DefaultColor;
        };
    }
    else {
        color = () => DefaultColor;
    }
    return {
        factory: CarbohydrateSymbolColorTheme,
        granularity: 'group',
        color: color,
        props: props,
        description: Description,
        legend: (0, legend_1.TableLegend)(constants_1.MonosaccharidesColorTable)
    };
}
exports.CarbohydrateSymbolColorThemeProvider = {
    name: 'carbohydrate-symbol',
    label: 'Carbohydrate Symbol',
    category: categories_1.ColorThemeCategory.Residue,
    factory: CarbohydrateSymbolColorTheme,
    getParams: getCarbohydrateSymbolColorThemeParams,
    defaultValues: param_definition_1.ParamDefinition.getDefaultValues(exports.CarbohydrateSymbolColorThemeParams),
    isApplicable: (ctx) => {
        return !!ctx.structure && ctx.structure.models.some(m => structure_1.Model.hasCarbohydrate(m));
    }
};
