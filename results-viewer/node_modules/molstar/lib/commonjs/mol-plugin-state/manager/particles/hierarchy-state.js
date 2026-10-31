"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildParticleHierarchy = buildParticleHierarchy;
exports.ParticleHierarchy = ParticleHierarchy;
const objects_1 = require("../../objects.js");
const mol_state_1 = require("../../../mol-state/index.js");
function buildParticleHierarchy(state, previous) {
    const build = BuildState(state, previous || ParticleHierarchy());
    doPreOrder(state.tree, build);
    if (previous)
        previous.refs.forEach(isRemoved, build);
    return { hierarchy: build.hierarchy, added: build.added, changed: build.changed };
}
function ParticleHierarchy() {
    return { lists: [], refs: new Map() };
}
function ParticleListRef(cell) {
    return { kind: 'particle-list', cell, version: cell.transform.version, representations: [] };
}
function ParticleRepresentationRef(cell, list) {
    return { kind: 'particle-representation', cell, version: cell.transform.version, list };
}
function BuildState(state, oldHierarchy) {
    return { state, oldHierarchy, hierarchy: ParticleHierarchy(), changed: false, added: new Set() };
}
function createOrUpdateRefList(state, cell, list, ctor, ...args) {
    const ref = ctor(...args);
    list.push(ref);
    state.hierarchy.refs.set(cell.transform.ref, ref);
    const old = state.oldHierarchy.refs.get(cell.transform.ref);
    if (old) {
        if (old.version !== cell.transform.version)
            state.changed = true;
    }
    else {
        state.added.add(ref.cell.transform.ref);
        state.changed = true;
    }
    return ref;
}
function isTypeRoot(t, target) {
    return (cell, state) => !target(state) && t.is(cell.obj);
}
function noop() { }
const Mapping = [
    [isTypeRoot(objects_1.PluginStateObject.Particle.List, t => t.currentList), (state, cell) => {
            state.currentList = createOrUpdateRefList(state, cell, state.hierarchy.lists, ParticleListRef, cell);
        }, state => state.currentList = void 0],
    [(cell, state) => {
            return !cell.state.isGhost && !!state.currentList && objects_1.PluginStateObject.Particle.Representation3D.is(cell.obj);
        }, (state, cell) => {
            if (state.currentList) {
                createOrUpdateRefList(state, cell, state.currentList.representations, ParticleRepresentationRef, cell, state.currentList);
            }
            return false;
        }, noop]
];
function isValidCell(cell) {
    if (!cell || !(cell === null || cell === void 0 ? void 0 : cell.parent) || !cell.parent.cells.has(cell.transform.ref))
        return false;
    const { obj } = cell;
    if (!obj || obj === mol_state_1.StateObject.Null || (cell.status !== 'ok' && cell.status !== 'error'))
        return false;
    return true;
}
function isRemoved(ref) {
    const { cell } = ref;
    if (isValidCell(cell))
        return;
    this.changed = true;
}
function _preOrderFunc(c) { _doPreOrder(this, this.tree.transforms.get(c)); }
function _doPreOrder(ctx, root) {
    const { state } = ctx;
    const cell = state.state.cells.get(root.ref);
    if (!isValidCell(cell))
        return;
    let onLeave = void 0;
    let end = false;
    for (const [test, f, l] of Mapping) {
        if (test(cell, state)) {
            const cont = f(state, cell);
            if (cont === false) {
                end = true;
                break;
            }
            onLeave = l;
            break;
        }
    }
    if (end)
        return;
    const children = ctx.tree.children.get(root.ref);
    if (children && children.size) {
        children.forEach(_preOrderFunc, ctx);
    }
    if (onLeave)
        onLeave(state);
}
function doPreOrder(tree, state) {
    const ctx = { tree, state };
    _doPreOrder(ctx, tree.root);
    return ctx.state;
}
