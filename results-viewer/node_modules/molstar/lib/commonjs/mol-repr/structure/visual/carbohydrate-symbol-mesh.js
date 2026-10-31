"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CarbohydrateSymbolParams = void 0;
exports.CarbohydrateSymbolVisual = CarbohydrateSymbolVisual;
const int_1 = require("../../../mol-data/int.js");
const base_1 = require("../../../mol-geo/geometry/base.js");
const sphere_1 = require("../../../mol-geo/geometry/mesh/builder/sphere.js");
const mesh_builder_1 = require("../../../mol-geo/geometry/mesh/mesh-builder.js");
const picking_1 = require("../../../mol-geo/geometry/picking.js");
const box_1 = require("../../../mol-geo/primitive/box.js");
const octahedron_1 = require("../../../mol-geo/primitive/octahedron.js");
const prism_1 = require("../../../mol-geo/primitive/prism.js");
const pyramid_1 = require("../../../mol-geo/primitive/pyramid.js");
const star_1 = require("../../../mol-geo/primitive/star.js");
const location_iterator_1 = require("../../../mol-geo/util/location-iterator.js");
const linear_algebra_1 = require("../../../mol-math/linear-algebra.js");
const loci_1 = require("../../../mol-model/loci.js");
const structure_1 = require("../../../mol-model/structure.js");
const constants_1 = require("../../../mol-model/structure/structure/carbohydrates/constants.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const complex_visual_1 = require("../complex-visual.js");
const common_1 = require("./util/common.js");
const t = linear_algebra_1.Mat4.identity();
const sVec = (0, linear_algebra_1.Vec3)();
const pd = (0, linear_algebra_1.Vec3)();
const SideFactor = 2 * 0.806; // 0.806 == Math.cos(Math.PI / 4)
const perforatedBox = (0, box_1.PerforatedBox)();
const perforatedOctagonalPyramid = (0, pyramid_1.PerforatedOctagonalPyramid)();
const perforatedStar = (0, star_1.Star)({ outerRadius: 1, innerRadius: 0.5, thickness: 0.5, pointCount: 5, perforated: true });
const perforatedOctahedron = (0, octahedron_1.PerforatedOctahedron)();
const diamondPrism = {
    caps: (0, prism_1.PolygonalPrism)(4, { subset: 'caps' }),
    sides: (0, prism_1.PolygonalPrism)(4, { subset: 'sides' }),
};
const pentagonalPrism = {
    caps: (0, prism_1.PolygonalPrism)(5, { subset: 'caps' }),
    sides: (0, prism_1.PolygonalPrism)(5, { subset: 'sides' }),
};
const hexagonalPrism = {
    caps: (0, prism_1.PolygonalPrism)(6, { subset: 'caps' }),
    sides: (0, prism_1.PolygonalPrism)(6, { subset: 'sides' }),
};
const shiftedHexagonalPrism = {
    caps: (0, prism_1.PolygonalPrism)(6, { shifted: true, subset: 'caps' }),
    sides: (0, prism_1.PolygonalPrism)(6, { shifted: true, subset: 'sides' }),
};
const heptagonalPrism = {
    caps: (0, prism_1.PolygonalPrism)(7, { subset: 'caps' }),
    sides: (0, prism_1.PolygonalPrism)(7, { subset: 'sides' }),
};
function createCarbohydrateSymbolMesh(ctx, structure, theme, props, mesh) {
    const builderState = mesh_builder_1.MeshBuilder.createState(256, 128, mesh);
    const { detail, sizeFactor } = props;
    const carbohydrates = structure.carbohydrates;
    const n = carbohydrates.elements.length;
    const l = structure_1.StructureElement.Location.create(structure);
    for (let i = 0; i < n; ++i) {
        const c = carbohydrates.elements[i];
        const ring = c.unit.rings.all[c.ringIndex];
        const shapeType = (0, constants_1.getSaccharideShape)(c.component.type);
        l.unit = c.unit;
        l.element = c.unit.elements[ring[0]];
        const size = theme.size.size(l);
        const radius = size * sizeFactor;
        const side = size * sizeFactor * SideFactor;
        const { center, normal, direction } = c.geometry;
        linear_algebra_1.Vec3.add(pd, center, direction);
        linear_algebra_1.Mat4.targetTo(t, center, pd, normal);
        linear_algebra_1.Mat4.setTranslation(t, center);
        builderState.currentGroup = i * 2;
        switch (shapeType) {
            case constants_1.SaccharideShape.FilledSphere: // e.g. 3d11
                (0, sphere_1.addSphereSubset)(builderState, center, radius, detail, 'ring');
                builderState.currentGroup += 1;
                (0, sphere_1.addSphereSubset)(builderState, center, radius, detail, 'caps');
                break;
            case constants_1.SaccharideShape.FilledCube: // e.g. 3d11
            case constants_1.SaccharideShape.CrossedCube: // e.g. 5hwa
                linear_algebra_1.Mat4.scaleUniformly(t, t, side);
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedBox);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotY90Z180);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedBox);
                break;
            case constants_1.SaccharideShape.FilledCone: // e.g. 9k1g
            case constants_1.SaccharideShape.DevidedCone: // e.g. 4y9v
                linear_algebra_1.Mat4.scaleUniformly(t, t, side * 1.2);
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedOctagonalPyramid);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZ90);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedOctagonalPyramid);
                break;
            case constants_1.SaccharideShape.FlatBox: // e.g. 1mfd
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side * 1.2, side * 0.6, side * 0.6));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedBox);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotY90Z180);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedBox);
                break;
            case constants_1.SaccharideShape.FilledStar: // e.g. 6rv7
                linear_algebra_1.Mat4.scaleUniformly(t, t, side);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedStar);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotX180);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedStar);
                break;
            case constants_1.SaccharideShape.FilledDiamond: // e.g. 9q5e
            case constants_1.SaccharideShape.DividedDiamond: // e.g. 1hv6
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side * 1.4, side * 1.4, side * 1.4));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedOctahedron);
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotY90);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, perforatedOctahedron);
                break;
            case constants_1.SaccharideShape.FlatDiamond: // no CCD codes mapped
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side, side / 2, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, diamondPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, diamondPrism.sides);
                break;
            case constants_1.SaccharideShape.DiamondPrism:
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side, side, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, diamondPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, diamondPrism.sides);
                break;
            case constants_1.SaccharideShape.PentagonalPrism:
            case constants_1.SaccharideShape.Pentagon: // e.g. 8jq5
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side, side, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, pentagonalPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, pentagonalPrism.sides);
                break;
            case constants_1.SaccharideShape.HexagonalPrism: // e.g. 9k1g
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side, side, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, hexagonalPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, hexagonalPrism.sides);
                break;
            case constants_1.SaccharideShape.HeptagonalPrism:
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZY90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side, side, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, heptagonalPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, heptagonalPrism.sides);
                break;
            case constants_1.SaccharideShape.FlatHexagon: // e.g. 3k8d
            default:
                linear_algebra_1.Mat4.mul(t, t, linear_algebra_1.Mat4.rotZYZ90);
                linear_algebra_1.Mat4.scale(t, t, linear_algebra_1.Vec3.set(sVec, side / 1.5, side, side / 2));
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, shiftedHexagonalPrism.caps);
                builderState.currentGroup += 1;
                mesh_builder_1.MeshBuilder.addPrimitive(builderState, t, shiftedHexagonalPrism.sides);
                break;
        }
    }
    return mesh_builder_1.MeshBuilder.getMesh(builderState);
}
exports.CarbohydrateSymbolParams = {
    ...complex_visual_1.ComplexMeshParams,
    detail: param_definition_1.ParamDefinition.Numeric(0, { min: 0, max: 3, step: 1 }, base_1.BaseGeometry.CustomQualityParamInfo),
    sizeFactor: param_definition_1.ParamDefinition.Numeric(1.75, { min: 0, max: 10, step: 0.01 }),
};
function CarbohydrateSymbolVisual(materialId) {
    return (0, complex_visual_1.ComplexMeshVisual)({
        defaultProps: param_definition_1.ParamDefinition.getDefaultValues(exports.CarbohydrateSymbolParams),
        createGeometry: createCarbohydrateSymbolMesh,
        createLocationIterator: CarbohydrateElementIterator,
        getLoci: getCarbohydrateLoci,
        eachLocation: eachCarbohydrate,
        setUpdateState: (state, newProps, currentProps) => {
            state.createGeometry = (newProps.sizeFactor !== currentProps.sizeFactor ||
                newProps.detail !== currentProps.detail);
        }
    }, materialId);
}
function CarbohydrateElementIterator(structure) {
    const carbElements = structure.carbohydrates.elements;
    const groupCount = carbElements.length * 2;
    const instanceCount = 1;
    const location = structure_1.StructureElement.Location.create(structure);
    function getLocation(groupIndex, instanceIndex) {
        const carb = carbElements[Math.floor(groupIndex / 2)];
        const ring = carb.unit.rings.all[carb.ringIndex];
        location.unit = carb.unit;
        location.element = carb.unit.elements[ring[0]];
        return location;
    }
    function isSecondary(elementIndex, instanceIndex) {
        return (elementIndex % 2) === 1;
    }
    return (0, location_iterator_1.LocationIterator)(groupCount, instanceCount, 1, getLocation, true, isSecondary);
}
/** Return a Loci for the elements of the whole residue of a carbohydrate. */
function getCarbohydrateLoci(pickingId, structure, id) {
    const { objectId, groupId } = pickingId;
    if (id === objectId) {
        if (groupId === picking_1.PickingId.Null) {
            return structure_1.Structure.Loci(structure);
        }
        else {
            const carb = structure.carbohydrates.elements[Math.floor(groupId / 2)];
            return (0, common_1.getAltResidueLociFromId)(structure, carb.unit, carb.residueIndex, carb.altId);
        }
    }
    return loci_1.EmptyLoci;
}
const __elementIndicesSet = new Set();
/** For each carbohydrate (usually a monosaccharide) when all its residue's elements are in a loci. */
function eachCarbohydrate(loci, structure, apply) {
    const { getElementIndices } = structure.carbohydrates;
    let changed = false;
    if (!structure_1.StructureElement.Loci.is(loci))
        return false;
    if (!structure_1.Structure.areEquivalent(loci.structure, structure))
        return false;
    for (const { unit, indices } of loci.elements) {
        if (!structure_1.Unit.isAtomic(unit))
            continue;
        __elementIndicesSet.clear();
        int_1.OrderedSet.forEach(indices, v => {
            const elementIndices = getElementIndices(unit, unit.elements[v]);
            for (let i = 0, il = elementIndices.length; i < il; ++i) {
                if (!__elementIndicesSet.has(elementIndices[i])) {
                    __elementIndicesSet.add(elementIndices[i]);
                    const firstGroup = elementIndices[i] * 2;
                    const groupInterval = int_1.Interval.ofRange(firstGroup, firstGroup + 1); // each residue has up to 2 groups
                    if (apply(groupInterval))
                        changed = true;
                }
            }
        });
    }
    return changed;
}
