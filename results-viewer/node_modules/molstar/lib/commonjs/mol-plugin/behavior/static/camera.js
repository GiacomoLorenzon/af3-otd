"use strict";
/**
 * Copyright (c) 2018-2024 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author David Sehnal <david.sehnal@gmail.com>
 * @author Adam Midlik <midlik@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerDefault = registerDefault;
exports.Reset = Reset;
exports.SetSnapshot = SetSnapshot;
exports.Focus = Focus;
exports.FocusObject = FocusObject;
exports.OrientAxes = OrientAxes;
exports.ResetAxes = ResetAxes;
const commands_1 = require("../../commands.js");
function registerDefault(ctx) {
    Reset(ctx);
    Focus(ctx);
    FocusObject(ctx);
    SetSnapshot(ctx);
    OrientAxes(ctx);
    ResetAxes(ctx);
}
function Reset(ctx) {
    commands_1.PluginCommands.Camera.Reset.subscribe(ctx, ({ snapshot, durationMs, easing, trajectory }) => {
        ctx.managers.camera.reset(snapshot, durationMs, { easing, trajectory });
    });
}
function SetSnapshot(ctx) {
    commands_1.PluginCommands.Camera.SetSnapshot.subscribe(ctx, ({ snapshot, durationMs, easing, trajectory }) => {
        ctx.managers.camera.setSnapshot(snapshot, durationMs, { easing, trajectory });
    });
}
function Focus(ctx) {
    commands_1.PluginCommands.Camera.Focus.subscribe(ctx, ({ center, radius, durationMs, easing, trajectory }) => {
        ctx.managers.camera.focusSphere({ center, radius }, { durationMs, easing, trajectory });
        ctx.events.canvas3d.settingsUpdated.next(undefined);
    });
}
function FocusObject(ctx) {
    commands_1.PluginCommands.Camera.FocusObject.subscribe(ctx, options => {
        ctx.managers.camera.focusObject(options);
    });
}
function OrientAxes(ctx) {
    commands_1.PluginCommands.Camera.OrientAxes.subscribe(ctx, ({ structures, durationMs, easing, trajectory }) => {
        ctx.managers.camera.orientAxes(structures, durationMs, { easing, trajectory });
    });
}
function ResetAxes(ctx) {
    commands_1.PluginCommands.Camera.ResetAxes.subscribe(ctx, ({ durationMs, easing, trajectory }) => {
        ctx.managers.camera.resetAxes(durationMs, { easing, trajectory });
    });
}
