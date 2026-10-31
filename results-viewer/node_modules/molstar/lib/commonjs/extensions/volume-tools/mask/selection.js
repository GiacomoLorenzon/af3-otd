"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MaskSelection = void 0;
const PropertyKey = '__mask-selection__';
/** Accessor for the `SelectionStore` attached to a volume (pattern of `BodyLabels`). */
exports.MaskSelection = {
    get(volume) {
        return volume._propertyData[PropertyKey];
    },
    /** Returns the existing store or attaches a fresh, empty one. */
    ensure(volume) {
        let store = exports.MaskSelection.get(volume);
        if (!store) {
            store = { selected: new Uint8Array(volume.grid.cells.data.length), version: 0 };
            volume._propertyData[PropertyKey] = store;
        }
        return store;
    },
    clear(volume) {
        delete volume._propertyData[PropertyKey];
    },
};
