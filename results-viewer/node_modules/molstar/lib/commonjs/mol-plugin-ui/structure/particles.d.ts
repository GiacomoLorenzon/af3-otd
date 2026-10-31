/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
import * as React from 'react';
import { CollapsableControls, CollapsableState } from '../base.js';
import { ActionMenu } from '../controls/action-menu.js';
interface ParticleSourceControlState extends CollapsableState {
    isBusy: boolean;
    show?: 'hierarchy' | 'add-repr';
}
export declare class ParticleSourceControls extends CollapsableControls<{}, ParticleSourceControlState> {
    protected defaultState(): ParticleSourceControlState;
    componentDidMount(): void;
    private item;
    get hierarchyItems(): ActionMenu.Item[];
    get addActions(): ActionMenu.Items;
    get isEmpty(): boolean;
    get label(): string;
    selectCurrent: ActionMenu.OnSelect;
    selectAdd: ActionMenu.OnSelect;
    toggleHierarchy: () => void;
    toggleAddRepr: () => void;
    toggleVisibility: () => void;
    private updateFrameQueueParams;
    private isUpdatingFrame;
    private _updateFrameIndex;
    updateFrameIndex: (params: any) => void;
    get frameIndex(): React.JSX.Element | null;
    renderControls(): React.JSX.Element;
}
export {};
