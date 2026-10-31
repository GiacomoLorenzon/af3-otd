"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BodyMaskFromLabelsTag = exports.BodyMaskFromLabels = void 0;
const volume_1 = require("../../../mol-model/volume.js");
const objects_1 = require("../../../mol-plugin-state/objects.js");
const mol_state_1 = require("../../../mol-state/index.js");
const mol_task_1 = require("../../../mol-task/index.js");
const param_definition_1 = require("../../../mol-util/param-definition.js");
const mask_compute_1 = require("./internal/mask-compute.js");
const labels_1 = require("./labels.js");
const types_1 = require("./types.js");
exports.BodyMaskFromLabelsTag = 'volume-segmentor-mask';
const BodyMaskFromLabels = objects_1.PluginStateTransform.BuiltIn({
    name: 'volume-body-mask-from-labels',
    display: { name: 'Body Mask', description: 'Soft-edged mask of one body, derived from the voxel labels attached to the source volume' },
    from: objects_1.PluginStateObject.Volume.Data,
    to: objects_1.PluginStateObject.Volume.Data,
    params: {
        bodyId: param_definition_1.ParamDefinition.Numeric(1, { min: 1, max: types_1.MaxBodyId, step: 1 }, { isHidden: true }),
        extend: param_definition_1.ParamDefinition.Numeric(6, { min: 0, max: 30, step: 1 }, { description: 'Extend (dilate) the body by this many voxels' }),
        softEdge: param_definition_1.ParamDefinition.Numeric(2, { min: 0, max: 30, step: 1 }, { description: 'Width of the cosine soft edge in voxels' }),
        pruneBelowThreshold: param_definition_1.ParamDefinition.Boolean(true, { isHidden: true }),
        threshold: param_definition_1.ParamDefinition.Value(volume_1.Volume.IsoValue.relative(1), { isHidden: true }),
        /** Mirrors `LabelStore.version`; bumping it recomputes the mask after labels change. */
        version: param_definition_1.ParamDefinition.Numeric(0, {}, { isHidden: true }),
    },
})({
    apply({ a, params }) {
        return mol_task_1.Task.create('Body Mask', async (ctx) => {
            var _a;
            const store = labels_1.BodyLabels.get(a.data);
            if (!store)
                throw new Error('No body labels are attached to the source volume.');
            const body = labels_1.BodyLabels.getBody(store, params.bodyId);
            const label = (_a = body === null || body === void 0 ? void 0 : body.name) !== null && _a !== void 0 ? _a : `Body ${params.bodyId}`;
            const thresholdAbs = volume_1.Volume.IsoValue.toAbsolute(params.threshold, a.data.grid.stats).absoluteValue;
            const result = await (0, mask_compute_1.computeBodyMask)(a.data, store.labels, params.bodyId, params, thresholdAbs, ctx);
            if (!result)
                throw new Error(`${label} has no voxels.`);
            const volume = (0, mask_compute_1.buildCroppedMaskVolume)(a.data, result, label);
            return new objects_1.PluginStateObject.Volume.Data(volume, {
                label,
                description: `${result.voxelCount.toLocaleString()} voxels, extend ${params.extend}, soft edge ${params.softEdge}`,
            });
        });
    },
    update() {
        return mol_state_1.StateTransformer.UpdateResult.Recreate;
    },
    dispose({ b }) {
        b === null || b === void 0 ? void 0 : b.data.customProperties.dispose();
    },
});
exports.BodyMaskFromLabels = BodyMaskFromLabels;
