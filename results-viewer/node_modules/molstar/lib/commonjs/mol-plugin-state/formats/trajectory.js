"use strict";
/**
 * Copyright (c) 2018-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Ludovic Autin <ludovic.autin@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BuiltInTrajectoryFormats = exports.Mol2Provider = exports.SdfProvider = exports.MolProvider = exports.GroProvider = exports.LammpsTrajectoryDataProvider = exports.LammpsDataProvider = exports.XyzProvider = exports.PqrProvider = exports.PdbqtProvider = exports.PdbProvider = exports.CifCoreProvider = exports.MmcifProvider = exports.TrajectoryFormatCategory = void 0;
const transforms_1 = require("../transforms.js");
const provider_1 = require("./provider.js");
exports.TrajectoryFormatCategory = 'Trajectory';
function defaultVisuals(plugin, data) {
    return plugin.builders.structure.hierarchy.applyPreset(data.trajectory, 'default');
}
exports.MmcifProvider = {
    label: 'mmCIF',
    description: 'mmCIF',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['cif', 'mmcif', 'mcif'],
    binaryExtensions: ['bcif'],
    isApplicable: (info, data) => {
        if (info.ext === 'mmcif' || info.ext === 'mcif')
            return true;
        // assume undetermined cif/bcif files are mmCIF
        if (info.ext === 'cif' || info.ext === 'bcif')
            return (0, provider_1.guessCifVariant)(info, data) === -1;
        return false;
    },
    parse: async (plugin, data, params) => {
        var _a, _b;
        const state = plugin.state.data;
        const cif = state.build().to(data)
            .apply(transforms_1.StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const trajectory = await cif
            .apply(transforms_1.StateTransforms.Model.TrajectoryFromMmCif, void 0, { tags: params === null || params === void 0 ? void 0 : params.trajectoryTags })
            .commit({ revertOnError: true });
        if ((((_b = (_a = cif.selector.cell) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data.blocks.length) || 0) > 1) {
            plugin.state.data.updateCellState(cif.ref, { isGhost: false });
        }
        return { trajectory };
    },
    parseRaw: async (plugin, ctx, data) => {
        const cif = await (0, provider_1.applyTransformerRaw)(plugin, ctx, transforms_1.StateTransforms.Data.ParseCif, (0, provider_1.rawDataObject)(data));
        const trajectory = await (0, provider_1.applyTransformerRaw)(plugin, ctx, transforms_1.StateTransforms.Model.TrajectoryFromMmCif, cif);
        return { trajectory: trajectory.data };
    },
    visuals: defaultVisuals
};
exports.CifCoreProvider = {
    label: 'cifCore',
    description: 'CIF Core',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['cif'],
    isApplicable: (info, data) => {
        if (info.ext === 'cif')
            return (0, provider_1.guessCifVariant)(info, data) === 'coreCif';
        return false;
    },
    parse: async (plugin, data, params) => {
        var _a, _b;
        const state = plugin.state.data;
        const cif = state.build().to(data)
            .apply(transforms_1.StateTransforms.Data.ParseCif, void 0, { state: { isGhost: true } });
        const trajectory = await cif
            .apply(transforms_1.StateTransforms.Model.TrajectoryFromCifCore, void 0, { tags: params === null || params === void 0 ? void 0 : params.trajectoryTags })
            .commit({ revertOnError: true });
        if ((((_b = (_a = cif.selector.cell) === null || _a === void 0 ? void 0 : _a.obj) === null || _b === void 0 ? void 0 : _b.data.blocks.length) || 0) > 1) {
            plugin.state.data.updateCellState(cif.ref, { isGhost: false });
        }
        return { trajectory };
    },
    parseRaw: async (plugin, ctx, data) => {
        const cif = await (0, provider_1.applyTransformerRaw)(plugin, ctx, transforms_1.StateTransforms.Data.ParseCif, (0, provider_1.rawDataObject)(data));
        const trajectory = await (0, provider_1.applyTransformerRaw)(plugin, ctx, transforms_1.StateTransforms.Model.TrajectoryFromCifCore, cif);
        return { trajectory: trajectory.data };
    },
    visuals: defaultVisuals
};
function directTrajectory(transformer, transformerParams) {
    return {
        parse: async (plugin, data, params) => {
            const state = plugin.state.data;
            const trajectory = await state.build().to(data)
                .apply(transformer, transformerParams, { tags: params === null || params === void 0 ? void 0 : params.trajectoryTags })
                .commit({ revertOnError: true });
            return { trajectory };
        },
        parseRaw: async (plugin, ctx, data) => {
            const trajectory = await (0, provider_1.applyTransformerRaw)(plugin, ctx, transformer, (0, provider_1.rawDataObject)(data), transformerParams);
            return { trajectory: trajectory.data };
        }
    };
}
exports.PdbProvider = {
    label: 'PDB',
    description: 'PDB',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['pdb', 'ent'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromPDB),
    visuals: defaultVisuals
};
exports.PdbqtProvider = {
    label: 'PDBQT',
    description: 'PDBQT',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['pdbqt'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromPDB, { variant: 'pdbqt' }),
    visuals: defaultVisuals
};
exports.PqrProvider = {
    label: 'PQR',
    description: 'PQR',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['pqr'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromPDB, { variant: 'pqr' }),
    visuals: defaultVisuals
};
exports.XyzProvider = {
    label: 'XYZ',
    description: 'XYZ',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['xyz'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromXYZ),
    visuals: defaultVisuals
};
exports.LammpsDataProvider = {
    label: 'Lammps Data',
    description: 'Lammps Data',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['data'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromLammpsData),
    visuals: defaultVisuals
};
exports.LammpsTrajectoryDataProvider = {
    label: 'Lammps Trajectory Data',
    description: 'Lammps Trajectory Data',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['lammpstrj'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromLammpsTrajData),
    visuals: defaultVisuals
};
exports.GroProvider = {
    label: 'GRO',
    description: 'GRO',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['gro'],
    binaryExtensions: [],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromGRO),
    visuals: defaultVisuals
};
exports.MolProvider = {
    label: 'MOL',
    description: 'MOL',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['mol'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromMOL),
    visuals: defaultVisuals
};
exports.SdfProvider = {
    label: 'SDF',
    description: 'SDF',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['sdf', 'sd'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromSDF),
    visuals: defaultVisuals
};
exports.Mol2Provider = {
    label: 'MOL2',
    description: 'MOL2',
    category: exports.TrajectoryFormatCategory,
    stringExtensions: ['mol2'],
    ...directTrajectory(transforms_1.StateTransforms.Model.TrajectoryFromMOL2),
    visuals: defaultVisuals
};
exports.BuiltInTrajectoryFormats = [
    ['mmcif', exports.MmcifProvider],
    ['cifCore', exports.CifCoreProvider],
    ['pdb', exports.PdbProvider],
    ['pdbqt', exports.PdbqtProvider],
    ['pqr', exports.PqrProvider],
    ['gro', exports.GroProvider],
    ['xyz', exports.XyzProvider],
    ['lammps_data', exports.LammpsDataProvider],
    ['lammps_traj_data', exports.LammpsTrajectoryDataProvider],
    ['mol', exports.MolProvider],
    ['sdf', exports.SdfProvider],
    ['mol2', exports.Mol2Provider],
];
