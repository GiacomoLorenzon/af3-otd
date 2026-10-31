/**
 * Copyright (c) 2019-2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author David Sehnal <david.sehnal@gmail.com>
 */
import { FileNameInfo } from '../../mol-util/file-info.js';
import { PluginStateObject } from '../objects.js';
import { DataFormatProvider } from './provider.js';
export declare class DataFormatRegistry {
    private _list;
    private _map;
    private _extensions;
    private _binaryExtensions;
    private _options;
    private _autoOrder;
    get types(): [name: string, label: string][];
    get extensions(): Set<string>;
    get binaryExtensions(): Set<string>;
    get options(): [name: string, label: string, category: string][];
    /**
     * Providers ordered for `auto()`: higher `priority` first, ties broken by registration
     * order (stable sort). Explicit priority makes auto-detection independent of the order
     * providers happen to be registered in the constructor below.
     */
    get autoOrder(): {
        name: string;
        provider: DataFormatProvider;
    }[];
    constructor();
    private _clear;
    add(name: string, provider: DataFormatProvider): void;
    remove(name: string): void;
    auto(info: FileNameInfo, dataStateObject: PluginStateObject.Data.Binary | PluginStateObject.Data.String): DataFormatProvider<any, any, any, any> | undefined;
    get(name: string): DataFormatProvider | undefined;
    get list(): {
        name: string;
        provider: DataFormatProvider;
    }[];
}
