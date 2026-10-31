import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { ParticleHierarchyManager } from '../../mol-plugin-state/manager/particles/hierarchy.js';
import { StateTransforms } from '../../mol-plugin-state/transforms.js';
import { PluginCommands } from '../../mol-plugin/commands.js';
import { State } from '../../mol-state/index.js';
import { Color } from '../../mol-util/color/index.js';
import { ParamDefinition } from '../../mol-util/param-definition.js';
import { CollapsableControls, PurePluginUIComponent } from '../base.js';
import { ActionMenu } from '../controls/action-menu.js';
import { CombinedColorControl } from '../controls/color.js';
import { Button, ControlGroup, IconButton } from '../controls/common.js';
import { AddSvg, CloseSvg, DeleteOutlinedSvg, MoreHorizSvg, ScatterPlotSvg, VisibilityOffOutlinedSvg, VisibilityOutlinedSvg } from '../controls/icons.js';
import { ParameterControls } from '../controls/parameters.js';
import { UpdateTransformControl } from '../state/update-transform.js';
export class ParticleSourceControls extends CollapsableControls {
    constructor() {
        super(...arguments);
        this.item = (ref) => {
            var _a;
            const selected = this.plugin.managers.particles.hierarchy.selection;
            const label = ((_a = ref.cell.obj) === null || _a === void 0 ? void 0 : _a.label) || 'Particles';
            const item = { kind: 'item', label, selected: selected === ref, value: ref };
            return item;
        };
        this.selectCurrent = (item) => {
            this.toggleHierarchy();
            if (!item)
                return;
            this.plugin.managers.particles.hierarchy.setCurrent(item.value);
        };
        this.selectAdd = (item) => {
            if (!item)
                return;
            this.setState({ show: void 0 });
            item.value();
        };
        this.toggleHierarchy = () => this.setState({ show: this.state.show !== 'hierarchy' ? 'hierarchy' : void 0 });
        this.toggleAddRepr = () => this.setState({ show: this.state.show !== 'add-repr' ? 'add-repr' : void 0 });
        this.toggleVisibility = () => {
            var _a, _b;
            const mng = this.plugin.managers.particles.hierarchy;
            const { current } = mng;
            const globalVisibility = !((_b = (_a = current.lists[0]) === null || _a === void 0 ? void 0 : _a.representations[0]) === null || _b === void 0 ? void 0 : _b.cell.state.isHidden);
            mng.toggleVisibility(current.lists.flatMap(l => l.representations), globalVisibility ? 'hide' : 'show');
        };
        this.updateFrameQueueParams = void 0;
        this.isUpdatingFrame = false;
        this.updateFrameIndex = (params) => {
            this.updateFrameQueueParams = params;
            this._updateFrameIndex();
        };
    }
    defaultState() {
        return {
            header: 'Particles',
            isCollapsed: false,
            isBusy: false,
            isHidden: true,
            brand: { accent: 'orange', svg: ScatterPlotSvg }
        };
    }
    componentDidMount() {
        this.subscribe(this.plugin.managers.particles.hierarchy.behaviors.selection, sel => {
            this.setState({ isHidden: sel.hierarchy.lists.length === 0 });
        });
        this.subscribe(this.plugin.behaviors.state.isBusy, v => {
            this.setState({ isBusy: v });
        });
    }
    get hierarchyItems() {
        const { current } = this.plugin.managers.particles.hierarchy;
        return current.lists.map(this.item);
    }
    get addActions() {
        const mng = this.plugin.managers.particles.hierarchy;
        const current = mng.selection;
        return ParticleHierarchyManager.getRepresentationTypes(this.plugin, current)
            .map(t => ActionMenu.Item(t[1], () => mng.addRepresentation(current, t[0])));
    }
    get isEmpty() {
        return this.plugin.managers.particles.hierarchy.current.lists.length === 0;
    }
    get label() {
        var _a;
        const selected = this.plugin.managers.particles.hierarchy.selection;
        if (!selected)
            return 'Nothing Selected';
        return ((_a = selected.cell.obj) === null || _a === void 0 ? void 0 : _a.label) || 'Particles';
    }
    async _updateFrameIndex() {
        if (!this.updateFrameQueueParams || this.isUpdatingFrame)
            return;
        const params = this.updateFrameQueueParams;
        this.updateFrameQueueParams = void 0;
        try {
            this.isUpdatingFrame = true;
            const list = this.plugin.managers.particles.hierarchy.selection;
            if (!list)
                return;
            await this.plugin.state.updateTransform(this.plugin.state.data, list.cell.transform.ref, params, 'Particle Frame Index');
        }
        finally {
            this.isUpdatingFrame = false;
            this._updateFrameIndex();
        }
    }
    get frameIndex() {
        var _a, _b;
        const list = this.plugin.managers.particles.hierarchy.selection;
        if (!list)
            return null;
        // only frames extracted from a multi-frame trajectory expose a frame index to scrub through
        if (list.cell.transform.transformer !== StateTransforms.Particles.ParticleListFromTrajectory)
            return null;
        const params = (_a = list.cell.params) === null || _a === void 0 ? void 0 : _a.definition;
        if (!params)
            return null;
        return _jsx(ParameterControls, { params: params, values: (_b = list.cell.params) === null || _b === void 0 ? void 0 : _b.values, onChangeValues: this.updateFrameIndex, isDisabled: this.state.isBusy });
    }
    renderControls() {
        const disabled = this.state.isBusy || this.isEmpty;
        const label = this.label;
        const selected = this.plugin.managers.particles.hierarchy.selection;
        const { current } = this.plugin.managers.particles.hierarchy;
        return _jsxs(_Fragment, { children: [_jsxs("div", { className: 'msp-flex-row', style: { marginTop: '1px' }, children: [_jsx(Button, { noOverflow: true, flex: true, onClick: this.toggleHierarchy, disabled: disabled, title: label, children: label }), !this.isEmpty && selected && _jsx(IconButton, { svg: AddSvg, onClick: this.toggleAddRepr, title: 'Add a representation for the current particle list.', toggleState: this.state.show === 'add-repr', disabled: disabled }), !this.isEmpty && _jsx(IconButton, { svg: VisibilityOutlinedSvg, onClick: this.toggleVisibility, toggleState: false, title: 'Toggle visibility of all particle lists.', disabled: disabled })] }), this.state.show === 'hierarchy' && _jsx(ActionMenu, { items: this.hierarchyItems, onSelect: this.selectCurrent }), this.state.show === 'add-repr' && _jsx(ActionMenu, { items: this.addActions, onSelect: this.selectAdd }), this.frameIndex, current.lists.length > 0 && _jsx("div", { style: { marginTop: '6px' }, children: current.lists.map((list) => _jsx(ParticleEntryControls, { list: list }, list.cell.transform.ref)) })] });
    }
}
function ParticleEntryControls({ list }) {
    var _a, _b;
    return _jsxs(_Fragment, { children: [_jsx("div", { className: 'msp-control-group-header', style: { marginTop: '1px' }, children: _jsx("div", { children: _jsx("b", { children: (_b = (_a = list.cell.obj) === null || _a === void 0 ? void 0 : _a.label) !== null && _b !== void 0 ? _b : 'n/a' }) }) }), list.representations.map(r => _jsx(ParticleRepresentationControls, { list: list, representation: r }, r.cell.transform.ref))] });
}
class ParticleRepresentationControls extends PurePluginUIComponent {
    constructor() {
        super(...arguments);
        this.state = { action: void 0 };
        this.remove = () => this.plugin.managers.particles.hierarchy.remove([this.props.representation], true);
        this.toggleVisible = (e) => {
            e.preventDefault();
            e.currentTarget.blur();
            this.plugin.managers.particles.hierarchy.toggleVisibility([this.props.representation]);
        };
        this.toggleColor = () => {
            this.setState({ action: this.state.action === 'select-color' ? undefined : 'select-color' });
        };
        this.toggleUpdate = () => this.setState({ action: this.state.action === 'update' ? void 0 : 'update' });
        this.highlight = (e) => {
            e.preventDefault();
            if (!this.props.representation.cell.parent)
                return;
            PluginCommands.Interactivity.Object.Highlight(this.plugin, { state: this.props.representation.cell.parent, ref: this.props.representation.cell.transform.ref });
        };
        this.clearHighlight = (e) => {
            e.preventDefault();
            PluginCommands.Interactivity.ClearHighlights(this.plugin);
        };
        this.focus = () => {
            var _a;
            const repr = this.props.representation;
            const lociList = (_a = repr.cell.obj) === null || _a === void 0 ? void 0 : _a.data.repr.getAllLoci();
            if (repr.cell.state.isHidden)
                this.plugin.managers.particles.hierarchy.toggleVisibility([this.props.representation], 'show');
            if (lociList)
                this.plugin.managers.camera.focusLoci(lociList, { extraRadius: 1 });
        };
        this.updateColor = ({ value }) => {
            const t = this.props.representation.cell.transform;
            return this.plugin.build().to(t.ref).update({
                ...t.params,
                colorTheme: {
                    name: 'uniform',
                    params: { value }
                },
            }).commit();
        };
    }
    componentDidMount() {
        this.subscribe(this.plugin.state.events.cell.stateUpdated, e => {
            if (State.ObjectEvent.isCell(e, this.props.representation.cell))
                this.forceUpdate();
        });
    }
    get color() {
        var _a, _b;
        const repr = this.props.representation.cell;
        const isUniform = ((_a = repr.transform.params) === null || _a === void 0 ? void 0 : _a.colorTheme.name) === 'uniform';
        if (!isUniform)
            return void 0;
        return (_b = repr.transform.params) === null || _b === void 0 ? void 0 : _b.colorTheme.params.value;
    }
    render() {
        var _a, _b, _c;
        const repr = this.props.representation.cell;
        const color = this.color;
        return _jsxs(_Fragment, { children: [_jsxs("div", { className: 'msp-flex-row', children: [color !== void 0 && _jsx(Button, { style: { backgroundColor: Color.toStyle(color), minWidth: 32, width: 32 }, onClick: this.toggleColor }), _jsxs(Button, { noOverflow: true, className: 'msp-control-button-label', title: `${(_a = repr.obj) === null || _a === void 0 ? void 0 : _a.label}. Click to focus.`, onClick: this.focus, onMouseEnter: this.highlight, onMouseLeave: this.clearHighlight, style: { textAlign: 'left' }, children: [(_b = repr.obj) === null || _b === void 0 ? void 0 : _b.label, _jsx("small", { className: 'msp-25-lower-contrast-text', style: { float: 'right' }, children: (_c = repr.obj) === null || _c === void 0 ? void 0 : _c.description })] }), _jsx(IconButton, { svg: repr.state.isHidden ? VisibilityOffOutlinedSvg : VisibilityOutlinedSvg, toggleState: false, onClick: this.toggleVisible, title: `${repr.state.isHidden ? 'Show' : 'Hide'} component`, small: true, className: 'msp-form-control', flex: true }), _jsx(IconButton, { svg: DeleteOutlinedSvg, onClick: this.remove, title: 'Remove', small: true }), _jsx(IconButton, { svg: MoreHorizSvg, onClick: this.toggleUpdate, title: 'Actions', toggleState: this.state.action === 'update' })] }), this.state.action === 'update' && !!repr.parent && _jsx("div", { style: { marginBottom: '6px' }, className: 'msp-accent-offset', children: _jsx(UpdateTransformControl, { state: repr.parent, transform: repr.transform, customHeader: 'none', noMargin: true }) }), this.state.action === 'select-color' && color !== void 0 && _jsx("div", { style: { marginBottom: '6px', marginTop: 1 }, className: 'msp-accent-offset', children: _jsx(ControlGroup, { header: 'Select Color', initialExpanded: true, hideExpander: true, hideOffset: true, onHeaderClick: this.toggleColor, topRightIcon: CloseSvg, noTopMargin: true, childrenClassName: 'msp-viewport-controls-panel-controls', children: _jsx(CombinedColorControl, { param: ParticleColorParam, value: this.color, onChange: this.updateColor, name: 'color', hideNameRow: true }) }) })] });
    }
}
const ParticleColorParam = ParamDefinition.Color(Color(0x121212));
