/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import type { IpcMainInvokeEvent } from "electron";

export * from "./updaterNative";

const run = promisify(execFile);

// Only the fixed replay command is exposed to Discord.
const script = `
$ErrorActionPreference = 'Stop'
$folder = [Environment]::GetFolderPath('ProgramFilesX86')
$dll = if ([Environment]::Is64BitProcess) { 'VoicemeeterRemote64.dll' } else { 'VoicemeeterRemote.dll' }
$path = Join-Path $folder "VB/Voicemeeter/$dll"
if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Voicemeeter Remote API introuvable' }
Add-Type -Namespace Audio -Name Remote -MemberDefinition @"
[DllImport(@"$path")] public static extern int VBVMR_Login();
[DllImport(@"$path")] public static extern int VBVMR_Logout();
[DllImport(@"$path", ExactSpelling=true)] public static extern int VBVMR_SetParameterFloat(string name, float value);
"@
if ([Console]::ReadLine() -ne "PLAY") { exit 0 }
$status = [Audio.Remote]::VBVMR_Login()
if ($status -lt 0) { throw "Login: $status" }
try {
    if ($status -ne 0) { throw 'Voicemeeter ferme' }
    $status = [Audio.Remote]::VBVMR_SetParameterFloat('Recorder.Replay', 1)
    if ($status -ne 0) { throw "Recorder.Replay: $status" }
    Start-Sleep -Milliseconds 100
} finally {
    [void][Audio.Remote]::VBVMR_Logout()
}
`;
const command = Buffer.from(script, "utf16le").toString("base64");

// Prepare PowerShell and the DLL bindings while Discord is idle. Each helper consumes one command.
function createHelper() {
    const shell = join(process.env.SystemRoot!, "System32/WindowsPowerShell/v1.0/powershell.exe");
    const result = run(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", command], { windowsHide: true });
    result.child.stdin?.on("error", () => {});
    return result;
}

const helpers = new Map<number, ReturnType<typeof createHelper>>();

export function prepare(event: IpcMainInvokeEvent) {
    const { sender } = event;
    const { id } = sender;
    if (process.platform !== "win32" || helpers.has(id)) return;
    const helper = createHelper();
    helpers.set(id, helper);
    const close = () => { helper.child.kill(); };
    sender.once("destroyed", close);
    sender.once("did-navigate", close);
    sender.once("render-process-gone", close);
    const cleanup = () => {
        sender.removeListener("destroyed", close);
        sender.removeListener("did-navigate", close);
        sender.removeListener("render-process-gone", close);
        if (helpers.get(id) === helper) helpers.delete(id);
    };
    void helper.then(cleanup, cleanup);
}

export function cancelPlayback(event: IpcMainInvokeEvent) {
    const { id } = event.sender;
    const helper = helpers.get(id);
    helpers.delete(id);
    helper?.child.kill();
}

export async function playCassette(event: IpcMainInvokeEvent) {
    prepare(event);
    const helper = helpers.get(event.sender.id);
    if (!helper?.child.stdin) throw new Error("Voicemeeter indisponible");
    const timeout = setTimeout(() => helper.child.kill(), 10000);
    try {
        helper.child.stdin.end("PLAY\n");
        await helper;
    } finally {
        clearTimeout(timeout);
    }
}
