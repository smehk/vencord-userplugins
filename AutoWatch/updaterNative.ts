/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import gitUpdater from "@main/updater/git";
import { fetchBuffer, fetchJson } from "@main/utils/http";
import type { IpcMainInvokeEvent } from "electron";
import { unzipSync } from "fflate";

type Manifest = Record<string, { version: number; sha256: string; }>;

const repo = "smehk/vencord-userplugins";
const release = `https://github.com/${repo}/releases/download/plugins/`;
const root = join(__dirname, "..");
const plugins = join(root, "src", "userplugins");
// Outside src, because Vencord would also load native.ts from a backup in userplugins.
const backups = join(root, "userplugins-backup");
const maxFileSize = 2 * 1024 * 1024;
const cacheTime = 10 * 60_000;

// Every plugin has a copy of this file. They share one check and install one update at a time.
const shared: { manifest?: Promise<Manifest>; fetchedAt: number; queue: Promise<unknown>; } =
    (globalThis as any)[Symbol.for("smehk.userplugins.updater.v1")] ??= { fetchedAt: 0, queue: Promise.resolve() };

function fetchManifest() {
    return fetchJson<Manifest>(release + "updates.json", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
}

function cachedManifest() {
    if (!shared.manifest || Date.now() - shared.fetchedAt > cacheTime) {
        shared.fetchedAt = Date.now();
        shared.manifest = fetchManifest();
        shared.manifest.catch(() => { shared.manifest = undefined; });
    }
    return shared.manifest;
}

function parseVersion(content: string, folder: string): number | undefined {
    const { source, version } = JSON.parse(content);
    return source === `${repo}/${folder}` && Number.isSafeInteger(version) ? version : undefined;
}

// Only the ZIP files contain version.json, so source copies are never overwritten.
async function installedVersion(folder: string) {
    if (typeof folder !== "string" || !/^[A-Za-z]+$/.test(folder)) return;
    try {
        return parseVersion(await readFile(join(plugins, folder, "version.json"), "utf8"), folder);
    } catch { }
}

function findUpdate(manifest: Manifest, folder: string, installed: number) {
    const latest = Object.hasOwn(manifest, folder) ? manifest[folder] : undefined;
    return latest && Number.isSafeInteger(latest.version) && latest.version > installed ? latest : undefined;
}

function extract(zip: Buffer, folder: string, version: number) {
    const files = unzipSync(zip, {
        filter({ name, originalSize }) {
            if (!/^(?:[A-Za-z]+\.(?:tsx?|css)|version\.json|LICENSE)$/.test(name) || originalSize > maxFileSize)
                throw new Error("Le ZIP contient un fichier inattendu.");
            return true;
        }
    });
    if (!files["index.ts"] && !files["index.tsx"]) throw new Error("Le ZIP est incomplet.");
    if (!files["version.json"] || parseVersion(Buffer.from(files["version.json"]).toString(), folder) !== version)
        throw new Error("Le ZIP ne correspond pas à cette mise à jour.");
    return files;
}

async function build() {
    if (!await gitUpdater.applyUpdate()) throw new Error("La compilation de Vencord a échoué.");
}

async function install(folder: string) {
    const installed = await installedVersion(folder);
    if (installed === undefined) throw new Error("Ce plugin n’a pas été installé depuis un ZIP.");
    const update = findUpdate(await fetchManifest(), folder, installed);
    if (!update) return;

    const zip = await fetchBuffer(`${release}${folder}.zip`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (createHash("sha256").update(zip).digest("hex") !== update.sha256)
        throw new Error("Le téléchargement est incomplet ou vient de changer. Réessaie dans quelques minutes.");
    const files = extract(zip, folder, update.version);

    const target = join(plugins, folder);
    const backup = join(backups, folder);
    const staging = join(backups, `${folder}.new`);
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    for (const [name, content] of Object.entries(files)) await writeFile(join(staging, name), content);

    await rm(backup, { recursive: true, force: true });
    await rename(target, backup);
    try {
        await rename(staging, target);
        await build();
    } catch (error) {
        await rm(target, { recursive: true, force: true });
        await rename(backup, target);
        // The failed build may have replaced some files in dist.
        await build().catch(() => { });
        throw error;
    }
}

export async function checkPluginUpdate(_: IpcMainInvokeEvent, folder: string) {
    const installed = await installedVersion(folder);
    if (installed === undefined) return;
    return findUpdate(await cachedManifest(), folder, installed)?.version;
}

export function installPluginUpdate(_: IpcMainInvokeEvent, folder: string): Promise<void> {
    const result = shared.queue.then(() => install(folder));
    shared.queue = result.catch(() => { });
    return result;
}
