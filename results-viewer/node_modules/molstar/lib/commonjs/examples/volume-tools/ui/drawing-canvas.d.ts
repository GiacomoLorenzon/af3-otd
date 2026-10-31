/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 * @author Tadej Satler <tadej.satler@gmail.com>
 */
import * as React from 'react';
import type { Point2D, ViewMask } from '../../../extensions/volume-tools/types.js';
interface Props {
    /** When set, renders this mask as a preview (pointer-events off, no drawing). */
    previewMask?: ViewMask;
    /** Called when the user successfully closes a new polygon. Only used when previewMask is unset. */
    onPolygonComplete?: (polygon: Point2D[], canvasW: number, canvasH: number) => void;
    /** CSS hex color (#rrggbb) used for the polygon; defaults to the mask creator orange. */
    color?: string;
}
export declare function DrawingCanvas({ previewMask, onPolygonComplete, color }: Props): React.JSX.Element;
export {};
