/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import { PluginContext } from '../../../mol-plugin/context.js';
import { PluginComponent } from '../../component.js';
import { ParticleHierarchy, ParticleHierarchyRef, ParticleListRef } from './hierarchy-state.js';
export declare class ParticleHierarchyManager extends PluginComponent {
    private plugin;
    private state;
    readonly behaviors: {
        selection: import("rxjs").BehaviorSubject<{
            hierarchy: ParticleHierarchy;
            list: ParticleListRef | undefined;
        }>;
    };
    private get dataState();
    get current(): ParticleHierarchy;
    get selection(): ParticleListRef | undefined;
    private sync;
    setCurrent(list?: ParticleListRef): void;
    remove(refs: (ParticleHierarchyRef | string)[], canUndo?: boolean): Promise<void> | undefined;
    toggleVisibility(refs: ReadonlyArray<ParticleHierarchyRef>, action?: 'show' | 'hide'): void;
    addRepresentation(ref: ParticleListRef, type: string): Promise<import("../../../mol-state/index.js").StateObjectSelector<import("../../objects.js").PluginStateObject.Particle.Representation3D, import("../../../mol-state/index.js").StateTransformer<import("../../../mol-state/index.js").StateObject<any, import("../../../mol-state/index.js").StateObject.Type<any>>, import("../../../mol-state/index.js").StateObject<any, import("../../../mol-state/index.js").StateObject.Type<any>>, any>>>;
    constructor(plugin: PluginContext);
}
export declare namespace ParticleHierarchyManager {
    function getRepresentationTypes(plugin: PluginContext, pivot: ParticleListRef | undefined): [string, string][];
}
