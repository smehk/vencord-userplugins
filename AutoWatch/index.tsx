/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin, { OptionType } from "@utils/types";
import { ApplicationStream, User } from "@vencord/discord-types";
import { findByCodeLazy, findByPropsLazy } from "@webpack";
import { ApplicationStreamingStore, Menu, UserStore, VoiceStateStore } from "@webpack/common";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

const watch = findByCodeLazy('type:"STREAM_WATCH"', ".selectParticipant(");
const closeStream = findByCodeLazy('type:"STREAM_CLOSE"', "canShowFeedback:");
const audio = findByPropsLazy("setLocalVolume", "setSpatialAudioOverrides");

const settings = definePluginSettings({
    users: { type: OptionType.CUSTOM, default: [] as string[] },
    watchOnJoin: {
        type: OptionType.BOOLEAN,
        description: "Ouvrir aussi les streams déjà lancés quand tu rejoins le vocal.",
        default: false
    },
    focus: {
        type: OptionType.BOOLEAN,
        description: "Afficher le partage en grand dans le vocal.",
        default: false
    },
    conflict: {
        type: OptionType.SELECT,
        description: "Quand un autre utilisateur de ta liste démarre un stream.",
        options: [
            { label: "Garder le stream ouvert", value: "keep", default: true },
            { label: "Remplacer par le nouveau stream", value: "replace" }
        ]
    },
    sound: {
        type: OptionType.SELECT,
        description: "Son des streams ouverts par AutoWatch.",
        options: [
            { label: "Garder le réglage Discord", value: "keep", default: true },
            { label: "Sans son", value: "mute" },
            { label: "Appliquer le volume choisi", value: "volume" }
        ]
    },
    volume: {
        type: OptionType.SLIDER,
        description: "Volume du stream en % pour le mode « Appliquer le volume choisi ».",
        markers: [0, 25, 50, 75, 100, 125, 150, 175, 200],
        default: 100,
        stickToMarkers: false
    }
});

const menu: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user || user.id === UserStore.getCurrentUser()?.id) return;
    const listed = settings.store.users.includes(user.id);
    const color = listed ? "#3ba55d" : "var(--text-muted)";
    const icon = ErrorBoundary.wrap(({ width = 20, height = 20 }) => (
        <svg width={width} height={height} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" aria-hidden="true">
            <rect x="2" y="4" width="20" height="14" rx="2" />
            <path d="M12 18v3m-5 0h10" />
            {!listed && <path d="M3 3 21 21" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />}
        </svg>
    ), { noop: true });
    children.push(<Menu.MenuItem id="vc-auto-watch" label={<span style={{ color }}>AutoWatch</span>} icon={icon} leadingAccessory={{ type: "icon", icon }} action={() => {
        const ids = settings.store.users;
        settings.store.users = ids.includes(user.id) ? ids.filter(id => id !== user.id) : [...ids, user.id];
    }} />);
};

let previousChannel: string | null = null;
let seen = new Set<string>();
let scheduled = false;
let generation = 0;

function streamKey(stream: ApplicationStream) {
    return stream.guildId ? `guild:${stream.guildId}:${stream.channelId}:${stream.ownerId}` : `call:${stream.channelId}:${stream.ownerId}`;
}

function checkStreams() {
    const me = UserStore.getCurrentUser()?.id;
    const channel = me && VoiceStateStore.getVoiceStateForUser(me)?.channelId || null;
    const joined = previousChannel !== channel;
    previousChannel = channel;
    const streams = channel ? ApplicationStreamingStore.getAllApplicationStreamsForChannel(channel) : [];
    const fresh = streams.filter(s => joined || !seen.has(s.ownerId));
    seen = new Set(streams.map(s => s.ownerId));
    if (!channel || (joined && !settings.store.watchOnJoin)) return;

    const active = ApplicationStreamingStore.getAllActiveStreamsForChannel(channel).filter(s => s.ownerId !== me);
    const replace = settings.store.conflict === "replace";
    if (!replace && active.length) return;
    const candidates = fresh.filter(s => settings.store.users.includes(s.ownerId) &&
        !ApplicationStreamingStore.isStreamMarkedFull(streamKey(s)) && !active.some(a => a.ownerId === s.ownerId));
    const target = replace ? candidates.at(-1) : candidates[0];
    if (!target) return;

    watch(target, { noFocus: !settings.store.focus, forceFocus: settings.store.focus, forceMultiple: true });
    if (!ApplicationStreamingStore.getActiveStreamForApplicationStream(target)) return;
    if (replace) for (const stream of active) closeStream(streamKey(stream), false);
    if (settings.store.sound !== "keep")
        audio.setLocalVolume(target.ownerId, settings.store.sound === "mute" ? 0 : settings.store.volume, "stream");
}

// Both stores can update during the same Flux dispatch. Read their settled state together.
function scheduleCheck() {
    if (scheduled) return;
    scheduled = true;
    const current = generation;
    queueMicrotask(() => {
        if (current !== generation) return;
        scheduled = false;
        checkStreams();
    });
}

export default definePlugin({
    name: "AutoWatch",
    description: "Ouvre les partages d’écran des utilisateurs de ta liste dans ton salon vocal.",
    authors: [ofau, najette],
    settings,
    contextMenus: { "user-context": menu },
    start() {
        startUpdater("AutoWatch", "AutoWatch");
        VoiceStateStore.addChangeListener(scheduleCheck);
        ApplicationStreamingStore.addChangeListener(scheduleCheck);
        scheduleCheck();
    },
    stop() {
        stopUpdater();
        VoiceStateStore.removeChangeListener(scheduleCheck);
        ApplicationStreamingStore.removeChangeListener(scheduleCheck);
        generation++;
        scheduled = false;
        previousChannel = null;
        seen.clear();
    }
});
