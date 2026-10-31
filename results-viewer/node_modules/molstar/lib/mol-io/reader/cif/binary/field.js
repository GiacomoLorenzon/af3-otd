/**
 * Copyright (c) 2017-2018 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Column, ColumnHelpers } from '../../../../mol-data/db.js';
import { decode } from '../../../common/binary-cif.js';
import { parseInt as fastParseInt, parseFloat as fastParseFloat } from '../../common/text/number-parser.js';
export function Field(column) {
    const mask = column.mask ? decode(column.mask) : void 0;
    const data = decode(column.data);
    const isNumeric = ColumnHelpers.isTypedArray(data);
    /** Masked values are missing data, hence `int`/`float` return the default value (0) for them,
     * consistent with the text and mmCIF parsers. If the mask is trivial, i.e. nothing is
     * actually masked, we can skip the per-value check altogether. */
    const hasMissingValues = !!mask && mask.some(v => v !== Column.ValueKinds.Present);
    /** only accessed when `hasMissingValues` is true, which implies `mask` is defined */
    const presentMask = mask;
    const str = isNumeric
        ? mask
            ? row => mask[row] === Column.ValueKinds.Present ? '' + data[row] : ''
            : row => '' + data[row]
        : mask
            ? row => mask[row] === Column.ValueKinds.Present ? data[row] : ''
            : row => data[row];
    const int = isNumeric
        ? hasMissingValues
            ? row => presentMask[row] === Column.ValueKinds.Present ? data[row] : 0
            : row => data[row]
        : row => { const v = data[row]; return fastParseInt(v, 0, v.length); };
    const float = isNumeric
        ? hasMissingValues
            ? row => presentMask[row] === Column.ValueKinds.Present ? data[row] : 0
            : row => data[row]
        : row => { const v = data[row]; return fastParseFloat(v, 0, v.length); };
    const valueKind = mask
        ? row => mask[row]
        : row => Column.ValueKinds.Present;
    const rowCount = data.length;
    return {
        __array: data,
        binaryEncoding: column.data.encoding,
        isDefined: true,
        rowCount,
        str,
        int,
        float,
        valueKind,
        areValuesEqual: (rowA, rowB) => data[rowA] === data[rowB],
        toStringArray: params => ColumnHelpers.createAndFillArray(rowCount, str, params),
        toIntArray: isNumeric
            ? hasMissingValues
                ? params => ColumnHelpers.typedArrayWindowMasked(data, presentMask, 0, params)
                : params => ColumnHelpers.typedArrayWindow(data, params)
            : params => ColumnHelpers.createAndFillArray(rowCount, int, params),
        toFloatArray: isNumeric
            ? hasMissingValues
                ? params => ColumnHelpers.typedArrayWindowMasked(data, presentMask, 0, params)
                : params => ColumnHelpers.typedArrayWindow(data, params)
            : params => ColumnHelpers.createAndFillArray(rowCount, float, params)
    };
}
