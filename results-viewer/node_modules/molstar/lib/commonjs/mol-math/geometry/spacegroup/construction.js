"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpacegroupCell = exports.Spacegroup = void 0;
const linear_algebra_1 = require("../../linear-algebra.js");
const tables_1 = require("./tables.js");
const symmetry_operator_1 = require("../../geometry/symmetry-operator.js");
const cell_1 = require("./cell.js");
var SpacegroupCell;
(function (SpacegroupCell) {
    /** Create a 'P 1' with cellsize [1, 1, 1] */
    SpacegroupCell.Zero = create('P 1', linear_algebra_1.Vec3.create(1, 1, 1), linear_algebra_1.Vec3.create(Math.PI / 2, Math.PI / 2, Math.PI / 2));
    /** True if the cell is a `SpacegroupCell` */
    function is(cell) {
        return typeof cell.name === 'string';
    }
    SpacegroupCell.is = is;
    /** True if 'P 1' with cellsize [1, 1, 1] */
    function isZero(cell) {
        if (!cell)
            return true;
        return cell.name === 'P 1' && cell.size[0] === 1 && cell.size[1] === 1 && cell.size[2] === 1;
    }
    SpacegroupCell.isZero = isZero;
    /** Returns Zero cell if the spacegroup does not exist */
    function create(nameOrNumber, size, anglesInRadians) {
        const entry = (0, tables_1.findSpacegroupEntry)(nameOrNumber);
        if (!entry) {
            console.warn(`Unknown spacegroup '${nameOrNumber}', returning a 'P 1' with cellsize [1, 1, 1]`);
            return SpacegroupCell.Zero;
        }
        const cell = cell_1.Cell.create(size, anglesInRadians, (0, tables_1.orderForEntry)(entry));
        return { ...cell, name: entry.names[0] };
    }
    SpacegroupCell.create = create;
    function getLabel(cell) {
        return cell_1.Cell.getLabel(cell, `Unit Cell <b>${cell.name}</b> #${(0, tables_1.getSpacegroupNumber)(cell.name)}`);
    }
    SpacegroupCell.getLabel = getLabel;
})(SpacegroupCell || (exports.SpacegroupCell = SpacegroupCell = {}));
var Spacegroup;
(function (Spacegroup) {
    /** P1 with [1, 1, 1] cell */
    Spacegroup.ZeroP1 = create(SpacegroupCell.Zero);
    function create(cell) {
        const entry = (0, tables_1.findSpacegroupEntry)(cell.name);
        if (!entry)
            throw new Error(`missing spacegroup entry for '${cell.name}'`);
        const num = entry.ccp4Number !== 0 ? entry.ccp4Number : entry.itaNumber;
        const operators = (0, tables_1.operatorsForEntry)(entry);
        return { name: cell.name, num, cell, basisop: entry.basisop, operators };
    }
    Spacegroup.create = create;
    /**
     * Assembles a `Spacegroup` from an already-computed operator list for a
     * non-default axis setting/description, given its xyz-style `basisop`
     * change-of-basis coordinate expression (e.g. `'y,x,-z'` or
     * `'x+y,-x+y,z'` - see the `Spacegroup.basisop` field). `num` is derived
     * from `cell.name` exactly as in `create`. This is intentionally
     * agnostic of any particular file format's own setting-numbering scheme
     * - callers that need to resolve such a scheme (e.g. MOL2 CRYSIN) into
     * `name` + `basisop` + `operators` should do so themselves and pass the
     * result here.
     */
    function createWithSetting(cell, name, basisop, operators) {
        const entry = (0, tables_1.findSpacegroupEntry)(cell.name);
        const num = entry ? (entry.ccp4Number !== 0 ? entry.ccp4Number : entry.itaNumber) : -1;
        return { name, num, cell: { ...cell, order: operators.length }, basisop, operators };
    }
    Spacegroup.createWithSetting = createWithSetting;
    const _ijkVec = (0, linear_algebra_1.Vec3)();
    const _tempMat = (0, linear_algebra_1.Mat4)();
    function setOperatorMatrix(spacegroup, index, i, j, k, target) {
        linear_algebra_1.Vec3.set(_ijkVec, i, j, k);
        linear_algebra_1.Mat4.fromTranslation(_tempMat, _ijkVec);
        return linear_algebra_1.Mat4.mul(target, linear_algebra_1.Mat4.mul(target, linear_algebra_1.Mat4.mul(target, spacegroup.cell.fromFractional, _tempMat), spacegroup.operators[index]), spacegroup.cell.toFractional);
    }
    Spacegroup.setOperatorMatrix = setOperatorMatrix;
    function getSymmetryOperator(spacegroup, spgrOp, i, j, k) {
        const operator = setOperatorMatrix(spacegroup, spgrOp, i, j, k, linear_algebra_1.Mat4.zero());
        return symmetry_operator_1.SymmetryOperator.create(symmetry_operator_1.SymmetryOperator.getSymmetryOperatorName(spgrOp, i, j, k), operator, { hkl: linear_algebra_1.Vec3.create(i, j, k), spgrOp });
    }
    Spacegroup.getSymmetryOperator = getSymmetryOperator;
    const _translationRef = (0, linear_algebra_1.Vec3)();
    const _translationRefSymop = (0, linear_algebra_1.Vec3)();
    const _translationRefOffset = (0, linear_algebra_1.Vec3)();
    const _translationSymop = (0, linear_algebra_1.Vec3)();
    /**
     * Get Symmetry operator for transformation around the given
     * reference point `ref` in fractional coordinates
     */
    function getSymmetryOperatorRef(spacegroup, spgrOp, i, j, k, ref) {
        const operator = linear_algebra_1.Mat4.zero();
        linear_algebra_1.Vec3.set(_ijkVec, i, j, k);
        linear_algebra_1.Vec3.floor(_translationRef, ref);
        linear_algebra_1.Mat4.copy(operator, spacegroup.operators[spgrOp]);
        linear_algebra_1.Vec3.floor(_translationRefSymop, linear_algebra_1.Vec3.transformMat4(_translationRefSymop, ref, operator));
        linear_algebra_1.Mat4.getTranslation(_translationSymop, operator);
        linear_algebra_1.Vec3.sub(_translationSymop, _translationSymop, _translationRefSymop);
        linear_algebra_1.Vec3.add(_translationSymop, _translationSymop, _translationRef);
        linear_algebra_1.Vec3.add(_translationSymop, _translationSymop, _ijkVec);
        linear_algebra_1.Mat4.setTranslation(operator, _translationSymop);
        linear_algebra_1.Mat4.mul(operator, spacegroup.cell.fromFractional, operator);
        linear_algebra_1.Mat4.mul(operator, operator, spacegroup.cell.toFractional);
        linear_algebra_1.Vec3.sub(_translationRefOffset, _translationRefSymop, _translationRef);
        const _i = i - _translationRefOffset[0];
        const _j = j - _translationRefOffset[1];
        const _k = k - _translationRefOffset[2];
        // const operator = setOperatorMatrixRef(spacegroup, spgrOp, i, j, k, ref, Mat4.zero());
        return symmetry_operator_1.SymmetryOperator.create(symmetry_operator_1.SymmetryOperator.getSymmetryOperatorName(spgrOp, _i, _j, _k), operator, { hkl: linear_algebra_1.Vec3.create(_i, _j, _k), spgrOp });
    }
    Spacegroup.getSymmetryOperatorRef = getSymmetryOperatorRef;
    function getOperatorXyz(op) {
        return [
            formatElement(getRotation(op[0], op[4], op[8]), getShift(op[12])),
            formatElement(getRotation(op[1], op[5], op[9]), getShift(op[13])),
            formatElement(getRotation(op[2], op[6], op[10]), getShift(op[14]))
        ].join(',');
    }
    Spacegroup.getOperatorXyz = getOperatorXyz;
    function getRotation(x, y, z) {
        const r = [];
        if (x > 0)
            r.push('+X');
        else if (x < 0)
            r.push('-X');
        if (y > 0)
            r.push('+Y');
        else if (y < 0)
            r.push('-Y');
        if (z > 0)
            r.push('+Z');
        else if (z < 0)
            r.push('-Z');
        if (r.length === 1) {
            return r[0].charAt(0) === '+' ? r[0].substr(1) : r[0];
        }
        if (r.length === 2) {
            const s0 = r[0].charAt(0);
            const s1 = r[1].charAt(0);
            if (s0 === '+')
                return `${r[0].substr(1)}${r[1]}`;
            if (s1 === '+')
                return `${r[1].substr(1)}${r[0]}`;
        }
        throw new Error(`unknown rotation '${r}', ${x} ${y} ${z}`);
    }
    function getShift(s) {
        switch (s) {
            case 1 / 2: return '1/2';
            case 1 / 4: return '1/4';
            case 3 / 4: return '3/4';
            case 1 / 3: return '1/3';
            case 2 / 3: return '2/3';
            case 1 / 6: return '1/6';
            case 5 / 6: return '5/6';
        }
        return '';
    }
    function formatElement(rotation, shift) {
        if (shift === '')
            return rotation;
        if (rotation.length > 2)
            return `${rotation}+${shift}`;
        return rotation.charAt(0) === '-' ? `${shift}${rotation}` : `${shift}+${rotation}`;
    }
})(Spacegroup || (exports.Spacegroup = Spacegroup = {}));
