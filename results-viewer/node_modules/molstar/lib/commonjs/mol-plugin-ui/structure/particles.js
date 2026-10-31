"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParticleSourceControls = void 0;
const jsx_runtime_1 = require("react/jsx-runtime");
const hierarchy_1 = require("../../mol-plugin-state/manager/particles/hierarchy.js");
const transforms_1 = require("../../mol-plugin-state/transforms.js");
const commands_1 = require("../../mol-plugin/commands.js");
const mol_state_1 = require("../../mol-state/index.js");
const color_1 = require("../../mol-util/color/index.js");
const param_definition_1 = require("../../mol-util/param-definition.js");
const base_1 = require("../base.js");
const action_menu_1 = require("../controls/action-menu.js");
const color_2 = require("../controls/color.js");
const common_1 = require("../controls/common.js");
const icons_1 = require("../controls/icons.js");
const parameters_1 = require("../controls/parameters.js");
const update_transform_1 = require("../state/update-transform.js");
class ParticleSourceControls extends base_1.CollapsableControls {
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
            brand: { accent: 'orange', svg: icons_1.ScatterPlotSvg }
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
        return hierarchy_1.ParticleHierarchyManager.getRepresentationTypes(this.plugin, current)
            .map(t => action_menu_1.ActionMenu.Item(t[1], () => mng.addRepresentation(current, t[0])));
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
        if (list.cell.transform.transformer !== transforms_1.StateTransforms.Particles.ParticleListFromTrajectory)
            return null;
        const params = (_a = list.cell.params) === null || _a === void 0 ? void 0 : _a.definition;
        if (!params)
            return null;
        return (0, jsx_runtime_1.jsx)(parameters_1.ParameterControls, { params: params, values: (_b = list.cell.params) === null || _b === void 0 ? void 0 : _b.values, onChangeValues: this.updateFrameIndex, isDisabled: this.state.isBusy });
    }
    renderControls() {
        const disabled = this.state.isBusy || this.isEmpty;
        const label = this.label;
        const selected = this.plugin.managers.particles.hierarchy.selection;
        const { current } = this.plugin.managers.particles.hierarchy;
        return (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: 'msp-flex-row', style: { marginTop: '1px' }, children: [(0, jsx_runtime_1.jsx)(common_1.Button, { noOverflow: true, flex: true, onClick: this.toggleHierarchy, disabled: disabled, title: label, children: label }), !this.isEmpty && selected && (0, jsx_runtime_1.jsx)(common_1.IconButton, { svg: icons_1.AddSvg, onClick: this.toggleAddRepr, title: 'Add a representation for the current particle list.', toggleState: this.state.show === 'add-repr', disabled: disabled }), !this.isEmpty && (0, jsx_runtime_1.jsx)(common_1.IconButton, { svg: icons_1.VisibilityOutlinedSvg, onClick: this.toggleVisibility, toggleState: false, title: 'Toggle visibility of all particle lists.', disabled: disabled })] }), this.state.show === 'hierarchy' && (0, jsx_runtime_1.jsx)(action_menu_1.ActionMenu, { items: this.hierarchyItems, onSelect: this.selectCurrent }), this.state.show === 'add-repr' && (0, jsx_runtime_1.jsx)(action_menu_1.ActionMenu, { items: this.addActions, onSelect: this.selectAdd }), this.frameIndex, current.lists.length > 0 && (0, jsx_runtime_1.jsx)("div", { style: { marginTop: '6px' }, children: current.lists.map((list) => (0, jsx_runtime_1.jsx)(ParticleEntryControls, { list: list }, list.cell.transform.ref)) })] });
    }
}
exports.ParticleSourceControls = ParticleSourceControls;
function ParticleEntryControls({ list }) {
    var _a, _b;
    return (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: 'msp-control-group-header', style: { marginTop: '1px' }, children: (0, jsx_runtime_1.jsx)("div", { children: (0, jsx_runtime_1.jsx)("b", { children: (_b = (_a = list.cell.obj) === null || _a === void 0 ? void 0 : _a.label) !== null && _b !== void 0 ? _b : 'n/a' }) }) }), list.representations.map(r => (0, jsx_runtime_1.jsx)(ParticleRepresentationControls, { list: list, representation: r }, r.cell.transform.ref))] });
}
class ParticleRepresentationControls extends base_1.PurePluginUIComponent {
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
            commands_1.PluginCommands.Interactivity.Object.Highlight(this.plugin, { state: this.props.representation.cell.parent, ref: this.props.representation.cell.transform.ref });
        };
        this.clearHighlight = (e) => {
            e.preventDefault();
            commands_1.PluginCommands.Interactivity.ClearHighlights(this.plugin);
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
            if (mol_state_1.State.ObjectEvent.isCell(e, this.props.representation.cell))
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
        return (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: 'msp-flex-row', children: [color !== void 0 && (0, jsx_runtime_1.jsx)(common_1.Button, { style: { backgroundColor: color_1.Color.toStyle(color), minWidth: 32, width: 32 }, onClick: this.toggleColor }), (0, jsx_runtime_1.jsxs)(common_1.Button, { noOverflow: true, className: 'msp-control-button-label', title: `${(_a = repr.obj) === null || _a === void 0 ? void 0 : _a.label}. Click to focus.`, onClick: this.focus, onMouseEnter: this.highlight, onMouseLeave: this.clearHighlight, style: { textAlign: 'left' }, children: [(_b = repr.obj) === null || _b === void 0 ? void 0 : _b.label, (0, jsx_runtime_1.jsx)("small", { className: 'msp-25-lower-contrast-text', style: { float: 'right' }, children: (_c = repr.obj) === null || _c === void 0 ? void 0 : _c.description })] }), (0, jsx_runtime_1.jsx)(common_1.IconButton, { svg: repr.state.isHidden ? icons_1.VisibilityOffOutlinedSvg : icons_1.VisibilityOutlinedSvg, toggleState: false, onClick: this.toggleVisible, title: `${repr.state.isHidden ? 'Show' : 'Hide'} component`, small: true, className: 'msp-form-control', flex: true }), (0, jsx_runtime_1.jsx)(common_1.IconButton, { svg: icons_1.DeleteOutlinedSvg, onClick: this.remove, title: 'Remove', small: true }), (0, jsx_runtime_1.jsx)(common_1.IconButton, { svg: icons_1.MoreHorizSvg, onClick: this.toggleUpdate, title: 'Actions', toggleState: this.state.action === 'update' })] }), this.state.action === 'update' && !!repr.parent && (0, jsx_runtime_1.jsx)("div", { style: { marginBottom: '6px' }, className: 'msp-accent-offset', children: (0, jsx_runtime_1.jsx)(update_transform_1.UpdateTransformControl, { state: repr.parent, transform: repr.transform, customHeader: 'none', noMargin: true }) }), this.state.action === 'select-color' && color !== void 0 && (0, jsx_runtime_1.jsx)("div", { style: { marginBottom: '6px', marginTop: 1 }, className: 'msp-accent-offset', children: (0, jsx_runtime_1.jsx)(common_1.ControlGroup, { header: 'Select Color', initialExpanded: true, hideExpander: true, hideOffset: true, onHeaderClick: this.toggleColor, topRightIcon: icons_1.CloseSvg, noTopMargin: true, childrenClassName: 'msp-viewport-controls-panel-controls', children: (0, jsx_runtime_1.jsx)(color_2.CombinedColorControl, { param: ParticleColorParam, value: this.color, onChange: this.updateColor, name: 'color', hideNameRow: true }) }) })] });
    }
}
const ParticleColorParam = param_definition_1.ParamDefinition.Color((0, color_1.Color)(0x121212));
