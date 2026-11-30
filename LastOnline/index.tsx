/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin, { OptionType } from "@utils/types";
import { User } from "@vencord/discord-types";
import { PresenceStore, React, showToast, UserStore } from "@webpack/common";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

const settings = definePluginSettings({
    history: { type: OptionType.CUSTOM, default: {} as Record<string, Record<string, number>> },
    clearHistory: {
        type: OptionType.COMPONENT,
        component: ErrorBoundary.wrap(() => (
            <Button variant="dangerPrimary" onClick={clearHistory}>Supprimer l’historique</Button>
        ), { noop: true })
    }
});

const onlineUsers = new Set<string>();
const lastOffline = new Map<string, number>();
const listeners = new Set<() => void>();
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let revision = 0;
let enabled = false;
let generation = 0;
let accountId: string | undefined;

function loadHistory() {
    const currentId = UserStore.getCurrentUser()?.id;
    if (currentId !== accountId) {
        accountId = currentId;
        onlineUsers.clear();
        lastOffline.clear();
        if (accountId) {
            for (const [id, time] of Object.entries(settings.store.history[accountId] ?? {})) {
                if (Number.isFinite(time) && time > 0) lastOffline.set(id, time);
            }
        }
    }
    return !!accountId;
}

function saveHistory() {
    if (accountId) settings.store.history = { ...settings.store.history, [accountId]: Object.fromEntries(lastOffline) };
}

function clearHistory() {
    if (!loadHistory()) return;
    lastOffline.clear();
    saveHistory();
    refresh();
    showToast({ text: "LastOnline : historique supprimé.", position: "top" });
}

function refresh() {
    revision++;
    listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function isOnline(status: string) {
    return status === "online" || status === "idle" || status === "dnd";
}

function seedOnlineUsers() {
    if (!loadHistory()) return;
    onlineUsers.clear();
    let changed = false;
    for (const id of PresenceStore.getUserIds()) {
        if (isOnline(PresenceStore.getStatus(id))) {
            onlineUsers.add(id);
            if (lastOffline.delete(id)) changed = true;
        }
    }
    if (changed) saveHistory();
    refresh();
}

function handlePresenceUpdate(status: string, userId: string) {
    if (isOnline(status)) {
        onlineUsers.add(userId);
        return lastOffline.delete(userId);
    } else if (status === "offline" && onlineUsers.delete(userId)) {
        lastOffline.set(userId, Date.now());
        return true;
    }
    return false;
}

function formatTime(time: number) {
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60_000));
    if (minutes >= 1440) return `${Math.floor(minutes / 1440)} j`;
    if (minutes >= 60) return `${Math.floor(minutes / 60)} h`;
    if (minutes > 0) return `${minutes} min`;
    return "moins d’une minute";
}

const RecentlyOffline = ErrorBoundary.wrap(({ user }: { user?: User; }) => {
    React.useSyncExternalStore(subscribe, () => revision);
    if (!enabled || !user || user.bot) return null;
    const time = lastOffline.get(user.id);
    if (time == null) return null;
    return (
        <span
            title={`Dernier passage hors ligne observé : ${new Date(time).toLocaleString()}`}
            style={{ color: "var(--text-muted)", fontSize: 11, whiteSpace: "nowrap" }}
        >
            Vu il y a {formatTime(time)}
        </span>
    );
}, { noop: true });

export default definePlugin({
    name: "LastOnline",
    description: "Affiche la dernière présence observée à côté des pseudos dans les messages privés et les listes de membres.",
    authors: [
        ofau,
        { name: "Nick", id: 0n },
        najette
    ],
    settings,
    renderMemberListDecorator: ({ user }) => <RecentlyOffline user={user} />,
    start() {
        startUpdater("LastOnline", "LastOnline");
        generation++;
        enabled = true;
        accountId = undefined;
        lastOffline.clear();
        seedOnlineUsers();
        refreshTimer = setInterval(refresh, 60_000);
    },
    stop() {
        stopUpdater();
        enabled = false;
        generation++;
        clearInterval(refreshTimer);
        refreshTimer = undefined;
        onlineUsers.clear();
        lastOffline.clear();
        refresh();
        accountId = undefined;
    },
    flux: {
        CONNECTION_OPEN() {
            const currentGeneration = generation;
            queueMicrotask(() => {
                if (enabled && currentGeneration === generation) seedOnlineUsers();
            });
        },
        LOGOUT() {
            generation++;
            onlineUsers.clear();
            lastOffline.clear();
            accountId = undefined;
            refresh();
        },
        PRESENCE_UPDATES({ updates }: { updates?: { status: string; user?: { id: string; }; userId?: string; }[]; }) {
            if (!enabled || !loadHistory()) return;
            let changed = false;
            for (const update of updates ?? []) {
                const userId = update.user?.id ?? update.userId;
                if (userId && handlePresenceUpdate(update.status, userId)) changed = true;
            }
            if (changed) saveHistory();
            refresh();
        }
    }
});
