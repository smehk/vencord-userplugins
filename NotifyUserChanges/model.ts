/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { OnlineStatus } from "@vencord/discord-types";

export const actions = {
    status: "Change de statut",
    avatar: "Change de photo de profil",
    displayName: "Change de nom d’affichage",
    nickname: "Change de pseudo sur un serveur",
    voiceJoin: "Rejoint un vocal",
    voiceLeave: "Quitte un vocal",
    voiceMove: "Change de vocal",
    streamStart: "Lance un partage d’écran",
    streamEnd: "Arrête son partage d’écran",
    cameraOn: "Active sa caméra",
    cameraOff: "Désactive sa caméra",
    activityStart: "Lance un jeu ou une activité",
    activityEnd: "Arrête un jeu ou une activité",
    activityChange: "Change de jeu ou d’activité"
} as const;

export type Action = keyof typeof actions;

const notificationPrefixes: Partial<Record<Exclude<Action, "status">, string>> = {
    avatar: "Photo de profil mise à jour",
    voiceJoin: "A rejoint ",
    voiceLeave: "A quitté ",
    streamStart: "Partage d’écran activé · ",
    streamEnd: "Partage d’écran arrêté · ",
    cameraOn: "Caméra activé · ",
    cameraOff: "Caméra arrêté · ",
    activityStart: "A lancé ",
    activityEnd: "A arrêté "
};

export function notificationTarget(action: Exclude<Action, "status">, text: string) {
    const prefix = notificationPrefixes[action];
    return prefix && text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

export type Preferences = Record<Action, boolean>;
export type Person = { name: string; enabled: boolean; events: Preferences; };
export type LogEntry = {
    id: string; userId: string; name: string; avatar?: string;
    action: Action; text: string; at: number;
    previousStatus?: OnlineStatus; status?: OnlineStatus;
    start?: number; end?: number; open?: boolean; interrupted?: boolean;
};
export type Account = { people: Record<string, Person>; logs: LogEntry[]; };
export type Snapshot = {
    status: OnlineStatus;
    profile?: { avatar: string | null; name: string; };
    nicknames: Record<string, { name: string; guild: string; }>;
    voice: { channel: string; channelName: string; guildId?: string; guildName?: string; label: string; stream: boolean; camera: boolean; };
    activities: Record<string, string>;
};
export type Change = {
    action: Action; text: string;
    previousStatus?: OnlineStatus; status?: OnlineStatus;
    session?: string; previousSession?: string; phase?: "start" | "end" | "replace";
};

export const statusLabels: Record<OnlineStatus, string> = {
    online: "En ligne",
    idle: "Absent",
    dnd: "Ne pas déranger",
    offline: "Hors ligne",
    invisible: "Invisible",
    streaming: "En stream",
    unknown: "Statut inconnu"
};

function parseStatus(label: string | undefined) {
    return (Object.keys(statusLabels) as OnlineStatus[]).find(status => status === label || statusLabels[status] === label);
}

export function getLoggedStatusTransition(entry: LogEntry) {
    if (entry.previousStatus && entry.status) return { previousStatus: entry.previousStatus, status: entry.status };
    // Older logs kept the transition in their display text.
    const [from, to] = entry.text.split(" → ");
    return { previousStatus: entry.previousStatus ?? parseStatus(from), status: entry.status ?? parseStatus(to) };
}

export function defaultPreferences(): Preferences {
    return Object.fromEntries(Object.keys(actions).map(key => [key, true])) as Preferences;
}

export function changesBetween(before: Snapshot, after: Snapshot): Change[] {
    const changes: Change[] = [];
    if (before.status !== after.status && ["online", "idle", "dnd", "offline", "invisible"].includes(after.status)) {
        changes.push({
            action: "status",
            text: `${statusLabels[before.status] ?? before.status} → ${statusLabels[after.status]}`,
            previousStatus: before.status,
            status: after.status
        });
    }
    if (before.profile && after.profile) {
        if (before.profile.avatar !== after.profile.avatar) changes.push({ action: "avatar", text: "Photo de profil mise à jour" });
        if (before.profile.name !== after.profile.name)
            changes.push({ action: "displayName", text: `${before.profile.name} → ${after.profile.name}` });
    }
    for (const [guildId, nick] of Object.entries(after.nicknames)) {
        const previous = before.nicknames[guildId];
        if (previous && previous.name !== nick.name)
            changes.push({ action: "nickname", text: `${nick.guild} · ${previous.name || "Sans pseudo"} → ${nick.name || "Sans pseudo"}` });
    }
    const old = before.voice;
    const next = after.voice;
    if (old.channel !== next.channel) {
        if (!old.channel) changes.push({ action: "voiceJoin", text: `A rejoint ${next.label}`, session: "voice", phase: "start" });
        else if (!next.channel) changes.push({ action: "voiceLeave", text: `A quitté ${old.label}`, session: "voice", phase: "end" });
        else changes.push({ action: "voiceMove", text: `${old.label} → ${next.label}`, session: "voice", phase: "replace" });
    }
    for (const [flag, start, end, noun] of [
        ["stream", "streamStart", "streamEnd", "Partage d’écran"],
        ["camera", "cameraOn", "cameraOff", "Caméra"]
    ] as const) {
        if (old[flag] && (!next[flag] || old.channel !== next.channel))
            changes.push({ action: end, text: `${noun} arrêté · ${old.label}`, session: flag, phase: "end" });
        if (next[flag] && (!old[flag] || old.channel !== next.channel))
            changes.push({ action: start, text: `${noun} activé · ${next.label}`, session: flag, phase: "start" });
    }
    const removed = Object.keys(before.activities).filter(key => !(key in after.activities));
    const added = Object.keys(after.activities).filter(key => !(key in before.activities));
    if (removed.length === 1 && added.length === 1) {
        changes.push({ action: "activityChange", text: `${before.activities[removed[0]]} → ${after.activities[added[0]]}`, previousSession: `activity:${removed[0]}`, session: `activity:${added[0]}`, phase: "replace" });
    } else {
        for (const key of removed) changes.push({ action: "activityEnd", text: `A arrêté ${before.activities[key]}`, session: `activity:${key}`, phase: "end" });
        for (const key of added) changes.push({ action: "activityStart", text: `A lancé ${after.activities[key]}`, session: `activity:${key}`, phase: "start" });
    }
    for (const [key, label] of Object.entries(after.activities)) {
        if (key in before.activities && before.activities[key] !== label)
            changes.push({ action: "activityChange", text: `${before.activities[key]} → ${label}`, session: `activity:${key}`, phase: "replace" });
    }
    return changes;
}

export type Session = { at: number; logId?: string; };

export function recordChange(account: Account, sessions: Map<string, Session>, userId: string, change: Change, at: number, id: string, avatar?: string): LogEntry | undefined {
    const key = `${userId}:${change.session}`;
    const previousKey = `${userId}:${change.previousSession ?? change.session}`;
    const previous = change.phase === "end" || change.phase === "replace" ? sessions.get(previousKey) : undefined;
    if (change.phase === "end" || change.phase === "replace") {
        if (previous?.logId) {
            const index = account.logs.findIndex(log => log.id === previous.logId);
            if (index !== -1) account.logs[index] = { ...account.logs[index], end: at, open: false };
        }
        sessions.delete(previousKey);
    }
    const person = account.people[userId];
    let entry: LogEntry | undefined;
    if (person?.enabled) {
        entry = { id, userId, name: person.name, avatar, action: change.action, text: change.text, at };
        if (change.previousStatus) entry.previousStatus = change.previousStatus;
        if (change.status) entry.status = change.status;
        if (change.phase === "start") { entry.start = at; entry.open = true; }
        if (change.phase === "end" || change.phase === "replace") { entry.start = previous?.at; entry.end = at; }
        account.logs.push(entry);
    }
    if (change.phase === "start" || change.phase === "replace")
        sessions.set(key, { at, logId: change.phase === "start" ? entry?.id : undefined });
    return entry;
}

export function interruptSessions(account: Account, sessions: Map<string, Session>, userId?: string) {
    account.logs = account.logs.map(log => log.open && (!userId || log.userId === userId) ? { ...log, open: false, interrupted: true } : log);
    for (const key of sessions.keys()) if (!userId || key.startsWith(`${userId}:`)) sessions.delete(key);
}

export function durationText(ms: number) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    const s = seconds % 60;
    return h ? `${h} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`;
}
