/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings, migratePluginSettings } from "@api/Settings";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import { findStoreLazy } from "@webpack";
import { SelectedChannelStore, showToast } from "@webpack/common";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

const RTCConnectionStore = findStoreLazy("RTCConnectionStore");

migratePluginSettings("JoinSound", "soundboard du 77 hewew", "fauCassette");

const Native = VencordNative.pluginHelpers["JoinSound"] as PluginNative<typeof import("./native")>;
const settings = definePluginSettings({
    onMove: {
        type: OptionType.BOOLEAN,
        description: "Rejouer la cassette quand tu passes directement dans un autre vocal.",
        default: true
    }
});

let channel: string | undefined;
let pending = false;
let running = false;
let queued = false;
let revision = 0;
let playingRequest = false;

function cancel() {
    revision++;
    if (playingRequest) {
        void Native.cancelPlayback().then(() => {
            if (running) return Native.prepare();
        }).catch(console.error);
    }
    playingRequest = false;
}

function check() {
    queued = false;
    if (!running) return;
    const selected = SelectedChannelStore?.getVoiceChannelId() || undefined;
    if (channel !== selected) {
        cancel();
        pending = !!selected && (!channel || settings.store.onMove);
        channel = selected;
    }
    const ready = selected && RTCConnectionStore?.getChannelId() === selected && RTCConnectionStore.getState() === "RTC_CONNECTED";
    if (!ready) {
        if (playingRequest) {
            cancel();
            pending = !!selected;
        }
        return;
    }
    if (!pending) return;
    pending = false;
    playingRequest = true;
    const attempt = revision;
    void Native.playCassette().catch(error => {
        if (attempt !== revision) return;
        console.error("[JoinSound]", error);
        showToast({ text: "Cassette indisponible. Vérifie que Voicemeeter est ouvert.", position: "top" });
    }).finally(() => {
        if (attempt === revision) {
            playingRequest = false;
            void Native.prepare().catch(console.error);
        }
    });
}

// Read both stores after Discord has finished processing the voice event.
function scheduleCheck() {
    if (queued) return;
    queued = true;
    queueMicrotask(check);
}

export default definePlugin({
    name: "JoinSound",
    description: "Joue automatiquement le son chargé dans la cassette de Voicemeeter dès que tu rejoins un salon vocal Discord.",
    authors: [ofau, najette],
    settings,
    start() {
        startUpdater("JoinSound", "JoinSound");
        running = true;
        void Native.prepare().catch(console.error);
        channel = SelectedChannelStore?.getVoiceChannelId() || undefined;
        pending = false;
        SelectedChannelStore?.addChangeListener(scheduleCheck);
        RTCConnectionStore?.addChangeListener(scheduleCheck);
    },
    stop() {
        stopUpdater();
        running = false;
        pending = false;
        revision++;
        playingRequest = false;
        void Native.cancelPlayback().catch(console.error);
        SelectedChannelStore?.removeChangeListener(scheduleCheck);
        RTCConnectionStore?.removeChangeListener(scheduleCheck);
    },
    flux: {
        VOICE_CHANNEL_SELECT: scheduleCheck,
        RTC_CONNECTION_STATE: scheduleCheck,
        VOICE_STATE_UPDATES: scheduleCheck
    }
});
