/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { Task } from '../../../mol-task/index.js';
import { StringLike } from '../../common/string-like.js';
import { ReaderResult as Result } from '../result.js';
import { DynamoTblSchema, DynamoTblTable } from './schema.js';
export type DynamoTblFieldName = keyof DynamoTblSchema;
export interface DynamoTblFile {
    readonly rowCount: number;
    readonly fieldNames: ReadonlyArray<DynamoTblFieldName>;
    readonly fields: DynamoTblTable;
}
export declare function parseDynamoTbl(data: StringLike): Task<Result<DynamoTblFile>>;
