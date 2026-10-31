/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
import { Bond, Model, StructureElement, Unit } from '../../mol-model/structure.js';
import { MonosaccharidesColorTable, SaccharideColors, isSaccharideShapeDivided } from '../../mol-model/structure/structure/carbohydrates/constants.js';
import { Color } from '../../mol-util/color/index.js';
import { TableLegend } from '../../mol-util/legend.js';
import { ParamDefinition as PD } from '../../mol-util/param-definition.js';
import { ColorThemeCategory } from './categories.js';
const DefaultColor = Color(0xCCCCCC);
const Description = 'Assigns colors according to the Symbol Nomenclature for Glycans (SNFG).';
export const CarbohydrateSymbolColorThemeParams = {};
export function getCarbohydrateSymbolColorThemeParams(ctx) {
    return CarbohydrateSymbolColorThemeParams; // TODO return copy
}
export function CarbohydrateSymbolColorTheme(ctx, props) {
    let color;
    if (ctx.structure) {
        const { elements, getElementIndices } = ctx.structure.carbohydrates;
        const getColor = (unit, index, isSecondary) => {
            if (!Unit.isAtomic(unit))
                return DefaultColor;
            const carbs = getElementIndices(unit, index);
            if (carbs.length === 0)
                return DefaultColor;
            const component = elements[carbs[0]].component;
            if (isSecondary && isSaccharideShapeDivided(component.type)) {
                return SaccharideColors.Secondary;
            }
            else {
                return component.color;
            }
        };
        color = (location, isSecondary) => {
            if (StructureElement.Location.is(location)) {
                return getColor(location.unit, location.element, isSecondary);
            }
            else if (Bond.isLocation(location)) {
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
        legend: TableLegend(MonosaccharidesColorTable)
    };
}
export const CarbohydrateSymbolColorThemeProvider = {
    name: 'carbohydrate-symbol',
    label: 'Carbohydrate Symbol',
    category: ColorThemeCategory.Residue,
    factory: CarbohydrateSymbolColorTheme,
    getParams: getCarbohydrateSymbolColorThemeParams,
    defaultValues: PD.getDefaultValues(CarbohydrateSymbolColorThemeParams),
    isApplicable: (ctx) => {
        return !!ctx.structure && ctx.structure.models.some(m => Model.hasCarbohydrate(m));
    }
};
