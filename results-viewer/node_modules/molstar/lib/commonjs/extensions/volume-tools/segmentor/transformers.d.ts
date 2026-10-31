/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import { Volume } from '../../../mol-model/volume.js';
import { PluginStateObject as SO } from '../../../mol-plugin-state/objects.js';
import { StateTransformer } from '../../../mol-state/index.js';
import { ParamDefinition as PD } from '../../../mol-util/param-definition.js';
export { BodyMaskFromLabels };
export declare const BodyMaskFromLabelsTag = "volume-segmentor-mask";
type BodyMaskFromLabels = typeof BodyMaskFromLabels;
declare const BodyMaskFromLabels: StateTransformer<SO.Volume.Data, SO.Volume.Data, PD.Normalize<{
    bodyId: number;
    extend: number;
    softEdge: number;
    pruneBelowThreshold: boolean;
    threshold: Volume.IsoValue;
    version: number;
}>>;
