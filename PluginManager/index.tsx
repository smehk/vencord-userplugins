/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import { definePluginSettings, SettingsStore } from "@api/Settings";
import { Button } from "@components/Button";
import { relaunch } from "@utils/native";
import definePlugin, { OptionType, type PluginNative } from "@utils/types";
import { useEffect, useState } from "@webpack/common";

type Native = PluginNative<typeof import("./native")>;
const native = () => VencordNative.pluginHelpers.PluginManager as Native;
const settings = definePluginSettings({
    automatic: {
        type: OptionType.BOOLEAN,
        description: "Installer automatiquement les nouveaux plugins et les mises à jour GitHub.",
        default: false,
        onChange: (enabled: boolean) => { if (enabled) void autoUpdate(); },
    },
    controls: { type: OptionType.COMPONENT, component: UpdateControls },
});

let timer: ReturnType<typeof setInterval> | undefined;
let installing: ReturnType<Native["apply"]> | undefined;

function install() {
    installing ??= (async () => {
        const result = await native().apply();
        for (const name of result.installed) {
            SettingsStore.store.plugins[name] = { ...SettingsStore.plain.plugins[name], enabled: true };
        }
        if (result.installed.length || result.updated.length) {
            showNotification({
                title: "Plugin Manager",
                body: "Installation terminée. Clique ici pour redémarrer Discord et appliquer les changements.",
                permanent: true,
                noPersist: true,
                onClick: relaunch,
            });
        }
        return result;
    })().finally(() => { installing = undefined; });
    return installing;
}

async function autoUpdate() {
    if (timer === undefined || !settings.store.automatic) return;
    try {
        await install();
    } catch (error) {
        showNotification({ title: "Plugin Manager : mise à jour impossible", body: String(error), noPersist: true });
    }
}

function UpdateControls() {
    const [result, setResult] = useState<Awaited<ReturnType<Native["check"]>>>();
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    async function check(apply = false) {
        setBusy(true);
        setMessage("");
        try {
            if (apply) {
                const { installed, updated } = await install();
                setMessage(installed.length || updated.length
                    ? installed.length + " installé(s), " + updated.length + " mis à jour. Redémarre Discord."
                    : "Les plugins gérés sont à jour.");
            }
            setResult(await native().check());
        } catch (error) {
            setMessage(String(error));
        } finally {
            setBusy(false);
        }
    }

    useEffect(() => { if (!IS_WEB && Boolean(native())) void check(); }, []);

    if (IS_WEB || !native()) return <p>Disponible dans Discord Desktop avec un checkout Vencord compilé depuis les sources.</p>;

    return <div>
        <Button disabled={busy} onClick={() => void check()}>Vérifier sur GitHub</Button>{" "}
        <Button disabled={busy || !result?.pending.length} onClick={() => void check(true)}>Tout installer et mettre à jour</Button>
        <p role="status">{busy ? "Vérification ou installation en cours…" : message}</p>
        {result?.pending.length ? <ul>{result.pending.map(({ folder, fresh }) =>
            <li key={folder}>{folder} {fresh ? "· Nouveau" : "· Mise à jour"}</li>)}</ul> : null}
        {result && !result.pending.length && !message && <p>Les plugins gérés sont à jour.</p>}
        {result?.local.length ? <p>Versions locales sans numéro conservées — {result.local.join(", ")}.</p> : null}
    </div>;
}

export default definePlugin({
    name: "PluginManager",
    description: "Installe et met à jour les plugins GitHub de smehk, avec un mode automatique facultatif.",
    authors: [{ name: "0fau", id: 0n }],
    settings,
    enabledByDefault: true,
    start() {
        if (IS_WEB || !native()) return;
        timer = setInterval(() => void autoUpdate(), 60 * 60_000);
        void autoUpdate();
    },
    stop() {
        clearInterval(timer);
        timer = undefined;
    },
});
