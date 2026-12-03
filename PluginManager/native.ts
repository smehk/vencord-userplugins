/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import gitUpdater from "@main/updater/git";
import { fetchBuffer, fetchJson } from "@main/utils/http";
import type { IpcMainInvokeEvent } from "electron";
import { unzipSync } from "fflate";

const repository = "smehk/vencord-userplugins";
const release = "https://github.com/" + repository + "/releases/download/plugins/";
const root = join(__dirname, "..");
const plugins = join(root, "src", "userplugins");
const folderPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const validFile = /^(?:[A-Za-z0-9_-]+\.(?:tsx?|css)|version\.json|LICENSE)$/;
const namePattern = /definePlugin\(\{\s*(["'])?name\1:\s*(["'\x60])(.+?)\2/;

type Release = { version: number; sha256: string; };
type Change = { folder: string; release: Release; fresh: boolean; };

// Share the install queue with the individual plugin updaters.
const shared: { queue: Promise<unknown>; } =
    (globalThis as any)[Symbol.for("smehk.userplugins.updater.v1")] ??= { fetchedAt: 0, queue: Promise.resolve() };

function parseVersion(text: string, folder: string): number | undefined {
    const { source, version } = JSON.parse(text);
    return source === repository + "/" + folder && Number.isSafeInteger(version) ? version : undefined;
}

async function inspectFolder(path: string) {
    try {
        return await lstat(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
}

async function plan() {
    if (!(await lstat(plugins)).isDirectory()) throw new Error("Le dossier src/userplugins du checkout Vencord est introuvable.");
    const manifest = await fetchJson<Record<string, Release>>(release + "updates.json", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
    });
    const changes: Change[] = [];
    const local: string[] = [];
    const entries = Object.entries(manifest);
    if (entries.length > 100) throw new Error("Le catalogue contient trop de plugins.");
    for (const [folder, latest] of entries) {
        if (!folderPattern.test(folder) || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(folder)
            || !latest || !Number.isSafeInteger(latest.version) || latest.version < 0 || !/^[a-f0-9]{64}$/.test(latest.sha256))
            throw new Error("Le catalogue contient une entrée invalide.");

        const target = join(plugins, folder);
        const info = await inspectFolder(target);
        if (!info) {
            changes.push({ folder, release: latest, fresh: true });
            continue;
        }

        let installed: number | undefined;
        if (info.isDirectory()) {
            try { installed = parseVersion(await readFile(join(target, "version.json"), "utf8"), folder); } catch { }
        }
        if (installed === undefined) local.push(folder);
        else if (latest.version > installed) changes.push({ folder, release: latest, fresh: false });
    }
    return { changes, local };
}

export async function check(_: IpcMainInvokeEvent) {
    const { changes, local } = await plan();
    return { pending: changes.map(({ folder, fresh }) => ({ folder, fresh })), local };
}

async function stagePlugin(change: Change, stage: string) {
    const { folder, release: latest } = change;
    const zip = await fetchBuffer(release + folder + ".zip", { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (zip.length > 12 * 1024 * 1024 || createHash("sha256").update(zip).digest("hex") !== latest.sha256)
        throw new Error("Archive GitHub invalide pour " + folder + ".");

    let total = 0;
    const names = new Set<string>();
    const files = unzipSync(zip, {
        filter({ name, originalSize }) {
            total += originalSize;
            const lower = name.toLowerCase();
            if (!validFile.test(name) || originalSize > 2 * 1024 * 1024 || total > 12 * 1024 * 1024 || names.has(lower) || names.size >= 64)
                throw new Error("Fichier inattendu dans " + folder + ".");
            names.add(lower);
            return true;
        },
    });
    const entry = files["index.ts"] ?? files["index.tsx"];
    const name = entry && namePattern.exec(Buffer.from(entry).toString("utf8"))?.[3];
    if (!name || !/^[A-Za-z][A-Za-z0-9 _-]{0,79}$/.test(name)
        || !files["version.json"] || parseVersion(Buffer.from(files["version.json"]).toString("utf8"), folder) !== latest.version)
        throw new Error("Le plugin " + folder + " ne correspond pas au catalogue.");

    await mkdir(stage);
    for (const [file, contents] of Object.entries(files)) await writeFile(join(stage, file), contents, { flag: "wx" });
    return name;
}

async function build() {
    if (!await gitUpdater.applyUpdate()) throw new Error("La compilation de Vencord a échoué.");
}

async function installBatch() {
    const { changes, local } = await plan();
    if (!changes.length) return { installed: [], updated: [], local };
    const backupRoot = join(root, "userplugins-backup");
    await mkdir(backupRoot, { recursive: true });
    if (!(await lstat(backupRoot)).isDirectory()) throw new Error("Dossier de sauvegarde invalide.");
    const batch = await mkdtemp(join(backupRoot, "manager-"));
    const prepared: { change: Change; target: string; staged: string; backup: string; name: string; }[] = [];
    const applied: typeof prepared = [];

    try {
        for (const change of changes) {
            const target = join(plugins, change.folder);
            const staged = join(batch, change.folder + ".new");
            const backup = join(batch, change.folder + ".backup");
            const name = await stagePlugin(change, staged);
            prepared.push({ change, target, staged, backup, name });
        }

        for (const item of prepared) {
            if (item.change.fresh && await inspectFolder(item.target))
                throw new Error("Un dossier a été ajouté entre-temps pour " + item.change.folder + ".");
            if (!item.change.fresh) await rename(item.target, item.backup);
            try {
                await rename(item.staged, item.target);
            } catch (error) {
                if (!item.change.fresh) await rename(item.backup, item.target);
                throw error;
            }
            applied.push(item);
        }
        await build();
    } catch (error) {
        for (const item of applied.reverse()) {
            await rename(item.target, item.staged);
            if (!item.change.fresh) await rename(item.backup, item.target);
        }
        if (applied.length) await build().catch(() => {});
        throw error;
    } finally {
        for (const item of prepared) await rm(item.staged, { recursive: true, force: true }).catch(() => {});
    }

    return {
        installed: prepared.filter(item => item.change.fresh).map(item => item.name),
        updated: prepared.filter(item => !item.change.fresh).map(item => item.name),
        local,
    };
}

export function apply(_: IpcMainInvokeEvent) {
    const result = shared.queue.then(installBatch);
    shared.queue = result.catch(() => {});
    return result;
}
