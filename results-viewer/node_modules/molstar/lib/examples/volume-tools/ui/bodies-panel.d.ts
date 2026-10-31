/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import * as React from 'react';
import { PluginContext } from '../../../mol-plugin/context.js';
import { VolumeSegmentorManager } from '../../../extensions/volume-tools/segmentor/index.js';
interface Props {
    plugin: PluginContext;
    manager: VolumeSegmentorManager;
}
export declare function BodiesPanel({ plugin, manager }: Props): React.JSX.Element;
export {};
