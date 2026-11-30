/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import { Logger } from "@utils/Logger";
import { relaunch } from "@utils/native";
import type { PluginNative } from "@utils/types";

const checkInterval = 60 * 60_000;

let timer: ReturnType<typeof setInterval> | undefined;
let notifiedVersion: number | undefined;

// Checks for updates on GitHub. Nothing is installed until the user clicks the notification.
export function startUpdater(plugin: string, folder: string) {
    if (IS_WEB) return;

    const logger = new Logger(`${plugin}Updater`);
    const native = VencordNative.pluginHelpers[plugin] as PluginNative<typeof import("./updaterNative")>;

    async function install() {
        try {
            showNotification({ title: plugin, body: "Installation de la mise à jour…", noPersist: true });
            await native.installPluginUpdate(folder);
            showNotification({
                title: `${plugin} est à jour`,
                body: "Clique ici pour redémarrer Discord et utiliser la nouvelle version.",
                permanent: true,
                noPersist: true,
                onClick: relaunch
            });
        } catch (error) {
            logger.error("Failed to install the update", error);
            notifiedVersion = undefined;
            const reason = String((error as Error)?.message ?? error).split("Error: ").pop();
            showNotification({
                title: `La mise à jour de ${plugin} a échoué`,
                body: `${reason} Si l’accès aux fichiers est refusé, vérifie l’accès contrôlé aux dossiers de Windows.`,
                permanent: true,
                noPersist: true
            });
        }
    }

    async function check() {
        try {
            const version = await native.checkPluginUpdate(folder);
            if (version === undefined || version === notifiedVersion || timer === undefined) return;
            notifiedVersion = version;
            showNotification({
                title: `${plugin} a reçu une mise à jour`,
                body: "Clique ici pour l’installer.",
                permanent: true,
                noPersist: true,
                onClick: install
            });
        } catch (error) {
            logger.warn("Failed to check for updates", error);
        }
    }

    stopUpdater();
    timer = setInterval(check, checkInterval);
    void check();
}

export function stopUpdater() {
    clearInterval(timer);
    timer = undefined;
}
