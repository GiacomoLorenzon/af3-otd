/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
/**
 * Registers the body-label color theme and creates the `VolumeSegmentorManager` for the plugin
 * (available via `VolumeSegmentorManager.get(plugin)`). `BodyMaskFromLabels` is a BuiltIn
 * transformer, registered at module load. For a full interactive UI, see `src/examples/volume-tools/`.
 */
export declare const VolumeSegmentorBehavior: import("../../../mol-state/index.js").StateTransformer<any, any, any>;
