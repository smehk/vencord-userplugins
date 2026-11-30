/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { clearAnimatedNotifications, showAnimatedNotification, useHasVisibleAnimatedNotifications } from "./AnimatedNotifications";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { Switch } from "@components/Switch";
import { useAwaiter } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import type { OnlineStatus, User } from "@vencord/discord-types";
import { findComponentByCodeLazy, findModuleId, LazyComponentWebpack, wreq } from "@webpack";
import { ChannelStore, GuildMemberStore, GuildStore, Menu, Modal, openModal, PresenceStore, React, Select, UserStore, VoiceStateStore } from "@webpack/common";
import type { ComponentType, ReactNode } from "react";

import { AnchoredSelect } from "./AnchoredSelect";
import { Account, Action, actions, changesBetween, defaultPreferences, durationText, getLoggedStatusTransition, interruptSessions, LogEntry, notificationTarget, recordChange, Session, Snapshot, statusLabels } from "./model";
import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

let account: Account = { people: {}, logs: [] };
let ownerId: string | undefined;
let enabled = false;
let paused = false;
let scheduled = false;
let generation = 0;
let revision = 0;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const snapshots = new Map<string, Snapshot>();
const sessions = new Map<string, Session>();
const HeaderBarIcon = findComponentByCodeLazy(".HEADER_BAR_BADGE_BOTTOM,", 'position:"bottom"');

const settings = definePluginSettings({
    accounts: { type: OptionType.CUSTOM, default: {} as Record<string, Account> },
    migrated: { type: OptionType.CUSTOM, default: false },
    userIds: { type: OptionType.CUSTOM, default: "" },
    notifyStatus: { type: OptionType.CUSTOM, default: true },
    notifyVoice: { type: OptionType.CUSTOM, default: false },
    controls: {
        type: OptionType.COMPONENT,
        component: ErrorBoundary.wrap(() => <NotifyPanel />, { noop: true })
    }
});

function refresh() {
    revision++;
    listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function useRevision() {
    React.useSyncExternalStore(subscribe, () => revision);
}

function save() {
    if (ownerId) settings.store.accounts = { ...settings.store.accounts, [ownerId]: JSON.parse(JSON.stringify(account)) };
    refresh();
}

function nameFor(id: string) {
    const user = UserStore.getUser(id);
    return user?.globalName || user?.username || account.people[id]?.name || id;
}

function ensureAccount() {
    const current = UserStore.getCurrentUser()?.id;
    if (current === ownerId) return !!ownerId;
    clearNotifications();
    if (ownerId) { interruptSessions(account, sessions); save(); }
    ownerId = current;
    snapshots.clear();
    sessions.clear();
    account = current ? JSON.parse(JSON.stringify(settings.store.accounts[current] ?? { people: {}, logs: [] })) : { people: {}, logs: [] };
    if (current) {
        interruptSessions(account, sessions);
        if (!settings.store.migrated) {
            for (const id of settings.store.userIds.split(",").map(id => id.trim()).filter(id => /^\d+$/.test(id))) {
                if (account.people[id]) continue;
                const events = defaultPreferences();
                for (const action of Object.keys(actions) as Action[]) events[action] = false;
                events.status = settings.store.notifyStatus;
                events.voiceJoin = events.voiceLeave = events.voiceMove = settings.store.notifyVoice;
                account.people[id] = { name: nameFor(id), enabled: true, events };
            }
            settings.store.migrated = true;
        }
        save();
    } else refresh();
    return !!current;
}

function snapshot(id: string): Snapshot {
    const user = UserStore.getUser(id);
    const voice = VoiceStateStore.getVoiceStateForUser(id);
    const channel = voice?.channelId ? ChannelStore.getChannel(voice.channelId) : undefined;
    const guildId = channel ? channel.guild_id : voice?.guildId;
    const guild = guildId ? GuildStore.getGuild(guildId) : undefined;
    const channelName = channel ? channel.name ?? "Vocal" : voice?.channelId ?? "Vocal";
    const nicknames: Snapshot["nicknames"] = {};
    for (const guildId of GuildMemberStore.memberOf(id)) {
        const member = GuildMemberStore.getMember(guildId, id);
        if (member) nicknames[guildId] = { name: member.nick ?? "", guild: GuildStore.getGuild(guildId)?.name ?? guildId };
    }
    const activities: Record<string, string> = {};
    for (const activity of PresenceStore.getActivities(id)) {
        if (activity.type === 4) continue;
        const key = `${activity.type}:${activity.application_id ?? activity.name}`;
        activities[key] = [...new Set([activity.name, activity.details, activity.state].filter(Boolean))].join(" · ");
    }
    return {
        status: PresenceStore.getStatus(id, null, "offline"),
        profile: user ? { avatar: user.avatar ?? null, name: user.globalName || user.username } : undefined,
        nicknames,
        voice: {
            channel: voice?.channelId ?? "",
            channelName,
            guildId: guildId ?? undefined,
            guildName: guild?.name,
            label: channel && guild?.name ? `${guild.name} / ${channelName}` : channelName,
            stream: !!voice?.channelId && !!(voice.selfStream ?? voice.stream),
            camera: !!voice?.channelId && !!voice.selfVideo
        },
        activities
    };
}

const Bell = ErrorBoundary.wrap(({ active = true, color }: { active?: boolean; color?: string; }) => (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color ?? (active ? "#8ea1e1" : "var(--text-muted)")} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4M12 1v1" />
        {!active && <path d="M3 3 21 21" strokeWidth="1.3" opacity="0.65" />}
    </svg>
), { noop: true });

type IconProps = { color: string; };

function nativeIcon(name: string) {
    return LazyComponentWebpack<IconProps>(() => {
        const id = findModuleId(`${name}:function`, 'viewBox:"0 0 24 24"');
        if (id != null) return wreq(id)[name];
    });
}

async function loadPhoneHangUpIcon() {
    // Discord registers this icon in a separate chunk loaded by its icon context.
    const path = "./PhoneHangUpIcon.web.tsx";
    const id = findModuleId(`"${path}":[`, '"./VoiceNormalIcon.web.tsx":[');
    if (id == null) return;
    const loadIcon = wreq(id) as (path: string) => Promise<{ PhoneHangUpIcon: ComponentType<IconProps>; }>;
    return (await loadIcon(path)).PhoneHangUpIcon;
}

function PhoneHangUpIcon(props: IconProps) {
    const [Icon] = useAwaiter(loadPhoneHangUpIcon);
    return Icon ? <Icon {...props} /> : null;
}

const actionIcons = {
    avatar: nativeIcon("ImageIcon"),
    displayName: nativeIcon("UserCircleIcon"),
    nickname: nativeIcon("PencilIcon"),
    voiceJoin: nativeIcon("VoiceNormalIcon"),
    voiceLeave: PhoneHangUpIcon,
    voiceMove: nativeIcon("ArrowAngleRightUpIcon"),
    streamStart: nativeIcon("ScreenArrowIcon"),
    streamEnd: nativeIcon("ScreenXIcon"),
    cameraOn: nativeIcon("VideoIcon"),
    cameraOff: nativeIcon("VideoSlashIcon"),
    activityStart: nativeIcon("GameControllerIcon"),
    activityEnd: nativeIcon("StopIcon"),
    activityChange: nativeIcon("ExperimentalGameControllerLinkIcon")
} satisfies Record<Exclude<Action, "status">, ComponentType<IconProps>>;

const UnknownStatusIcon = nativeIcon("CircleQuestionIcon");

const ActionIcon = ErrorBoundary.wrap(({ action }: { action: Exclude<Action, "status">; }) => {
    const Icon = actionIcons[action];
    return <Icon color="currentColor" />;
}, { noop: true });

const StatusIcon = ErrorBoundary.wrap(({ status }: { status: OnlineStatus; }) => {
    if (status === "unknown") return <UnknownStatusIcon color="currentColor" />;
    const variant = status === "invisible" ? "offline" : status;
    const color = variant === "streaming" ? "var(--status-streaming, #9146ff)" : `var(--icon-status-${variant})`;
    return <svg viewBox="0 0 14 14">
        <rect width="14" height="14" mask={`url(#svg-mask-status-${variant})`} fill={color} />
    </svg>;
}, { noop: true });

function StatusLabel({ status }: { status: OnlineStatus; }) {
    return <span className="vc-notify-status">
        <span className="vc-notify-action-icon" aria-hidden="true"><StatusIcon status={status} /></span>
        <span>{statusLabels[status]}</span>
    </span>;
}

function entryBody(entry: LogEntry) {
    if (entry.action !== "status") return entry.text;
    const { previousStatus, status } = getLoggedStatusTransition(entry);
    if (!previousStatus || !status) return entry.text;
    return <><StatusLabel status={previousStatus} />{" → "}<StatusLabel status={status} /></>;
}

function VoiceChannelLabel({ name, guildName, destination = false }: { name: string; guildName?: string; destination?: boolean; }) {
    return <span className="vc-notify-voice-channel">
        {destination && <span>→</span>}
        <span className="vc-notify-voice-location">
            {guildName && <>{guildName}{" / "}</>}
            <span className="vc-notify-voice-name">
                <span className="vc-notify-action-icon" aria-hidden="true"><ActionIcon action="voiceJoin" /></span>
                <span>{name}</span>
            </span>
        </span>
    </span>;
}

function voiceNotificationTarget(action: Action, previous: Snapshot["voice"], next: Snapshot["voice"]) {
    switch (action) {
        case "voiceJoin":
        case "streamStart":
        case "cameraOn":
            return <VoiceChannelLabel name={next.channelName} guildName={next.guildName} />;
        case "voiceLeave":
        case "streamEnd":
        case "cameraOff":
            return <VoiceChannelLabel name={previous.channelName} guildName={previous.guildName} />;
        case "voiceMove": {
            const sameGuild = previous.guildId != null && previous.guildId === next.guildId;
            return <>
                <VoiceChannelLabel name={previous.channelName} guildName={previous.guildName ?? (sameGuild ? next.guildName : undefined)} />
                {" "}
                <VoiceChannelLabel name={next.channelName} guildName={sameGuild ? undefined : next.guildName} destination />
            </>;
        }
    }
}

function ActionLabel({ entry }: { entry: LogEntry; }) {
    if (entry.action === "status") return actions.status;
    return <span className="vc-notify-action">
        <span className="vc-notify-action-icon" aria-hidden="true"><ActionIcon action={entry.action} /></span>
        <span>{actions[entry.action]}</span>
    </span>;
}

function notify(entry: LogEntry, voiceTarget?: ReactNode) {
    const { action, start, end } = entry;
    const target = action !== "status" && (voiceTarget ?? notificationTarget(action, entry.text));
    showAnimatedNotification({
        source: "user-changes",
        title: entry.name,
        body: action === "status" ? entryBody(entry) : <>
            <ActionLabel entry={entry} />
            {target && <span className="vc-notify-action-target">{target}</span>}
        </>,
        icon: entry.avatar,
        at: entry.at,
        detail: action !== "status" && start != null && end != null ? durationText(end - start) : undefined,
        timeout: 6500,
        onClick: () => openHistory(entry.userId)
    });
}

function clearNotifications() {
    clearAnimatedNotifications("user-changes");
}

function testNotification() {
    const user = UserStore.getCurrentUser();
    const status = user ? PresenceStore.getStatus(user.id, null, "offline") : "online";
    const previousStatus = status === "online" ? "offline" : "online";
    notify({
        id: crypto.randomUUID(),
        userId: user?.id ?? "",
        name: "Test de notification",
        avatar: user?.getAvatarURL(void 0, 64, true),
        action: "status",
        previousStatus,
        status,
        text: `${statusLabels[previousStatus]} → ${statusLabels[status]}`,
        at: Date.now()
    });
}

function scan() {
    if (!enabled || paused || !ensureAccount()) return;
    let changed = false;
    const notifications: Array<{ entry: LogEntry; voiceTarget: ReactNode; }> = [];
    for (const [id, person] of Object.entries(account.people)) {
        if (!person.enabled) continue;
        const next = snapshot(id);
        const previous = snapshots.get(id);
        snapshots.set(id, next);
        const name = nameFor(id);
        if (person.name !== name) { person.name = name; changed = true; }
        if (!previous) continue;
        const changes = changesBetween(previous, next);
        for (const change of changes) {
            const user = UserStore.getUser(id);
            const entry = recordChange(account, sessions, id, change, Date.now(), crypto.randomUUID(), user?.getAvatarURL(void 0, 64, true));
            if (entry && person.events[change.action])
                notifications.push({ entry, voiceTarget: voiceNotificationTarget(change.action, previous.voice, next.voice) });
            changed = true;
        }
    }
    if (changed) save();
    for (const { entry, voiceTarget } of notifications) notify(entry, voiceTarget);
}

function scheduleScan() {
    if (!enabled || paused || scheduled) return;
    scheduled = true;
    const current = generation;
    queueMicrotask(() => {
        if (current !== generation) return;
        scheduled = false;
        try { scan(); } catch (error) { console.error("[NotifyUserChanges]", error); }
    });
}

function setPersonEnabled(id: string, value: boolean) {
    if (!ensureAccount()) return;
    const person = account.people[id] ?? { name: nameFor(id), enabled: false, events: defaultPreferences() };
    person.enabled = value;
    account.people[id] = person;
    interruptSessions(account, sessions, id);
    if (value) snapshots.set(id, snapshot(id));
    else snapshots.delete(id);
    save();
}

const userMenu: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    try {
        if (!user || user.id === UserStore.getCurrentUser()?.id || !ensureAccount()) return;
        const active = !!account.people[user.id]?.enabled;
        const color = active ? "#8ea1e1" : "var(--text-muted)";
        const icon = ErrorBoundary.wrap(() => <Bell active={active} />, { noop: true });
        children.push(<Menu.MenuItem
            id="toggle-notify-user"
            label={<span style={{ color }}>{active ? "dont notify" : "notify"}</span>}
            leadingAccessory={{ type: "icon", icon }}
            action={() => setPersonEnabled(user.id, !account.people[user.id]?.enabled)}
        />);
    } catch (error) { console.error("[NotifyUserChanges] Menu", error); }
};

const PersonSettings = ErrorBoundary.wrap(({ initialUser = "" }: { initialUser?: string; }) => {
    useRevision();
    const [selected, select] = React.useState(initialUser);
    const ids = Object.keys(account.people);
    const id = ids.includes(selected) ? selected : ids[0];
    const person = account.people[id];
    if (!person) return <div className="vc-notify-empty">Clic droit sur une personne → notify pour l’ajouter ici.</div>;
    const user = UserStore.getUser(id);
    return <div className="vc-notify-panel">
        <Select
            placeholder="Personne à configurer"
            options={ids.map(userId => ({ value: userId, label: `${nameFor(userId)}${account.people[userId].enabled ? "" : " (désactivé)"}` }))}
            select={select}
            isSelected={value => value === id}
            serialize={String}
            closeOnSelect={true}
        />
        <div className="vc-notify-card">
            <div className="vc-notify-row">
                <div className="vc-notify-person">
                    {user && <img className="vc-notify-avatar" src={user.getAvatarURL(void 0, 64, true)} alt="" />}
                    <strong>{nameFor(id)}</strong>
                </div>
                <label aria-label={`Notifications de ${nameFor(id)}`}><Switch checked={person.enabled} onChange={value => setPersonEnabled(id, value)} /></label>
            </div>
            {(Object.entries(actions) as [Action, string][]).map(([action, label]) => <label className="vc-notify-row" key={action}>
                <span>{label}</span>
                <Switch checked={person.events[action]} onChange={value => { person.events[action] = value; save(); }} />
            </label>)}
        </div>
        <div className="vc-notify-muted">Les options contrôlent uniquement les notifications. Tous les événements observés sont enregistrés dans les logs tant que cette personne est suivie.</div>
    </div>;
}, { noop: true });

function localDay(time: number) {
    const date = new Date(time);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const DateFilter = ErrorBoundary.wrap(({ value, onChange }: { value: string; onChange: (value: string) => void; }) => {
    const [open, setOpen] = React.useState(false);
    const [month, setMonth] = React.useState(() => new Date());
    const year = month.getFullYear();
    const index = month.getMonth();
    const offset = (new Date(year, index, 1).getDay() + 6) % 7;
    const count = new Date(year, index + 1, 0).getDate();
    return <div className="vc-notify-date" onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
        <button className="vc-notify-date-trigger" aria-label="Filtrer par date" aria-expanded={open} onClick={() => setOpen(!open)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 2v6m10-6v6M3 11h18" /></svg>
            {value ? new Date(`${value}T12:00:00`).toLocaleDateString() : "Toutes les dates"}
        </button>
        {open && <div className="vc-notify-calendar" role="group" aria-label="Choisir une date">
            <div className="vc-notify-calendar-heading">
                <button className="vc-notify-icon-button" aria-label="Mois précédent" onClick={() => setMonth(new Date(year, index - 1, 1))}>‹</button>
                <strong>{month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</strong>
                <button className="vc-notify-icon-button" aria-label="Mois suivant" onClick={() => setMonth(new Date(year, index + 1, 1))}>›</button>
            </div>
            <div className="vc-notify-calendar-grid">
                {["L", "M", "M", "J", "V", "S", "D"].map((label, i) => <span key={`day-${i}`}>{label}</span>)}
                {Array.from({ length: offset }, (_, i) => <span key={`blank-${i}`} />)}
                {Array.from({ length: count }, (_, i) => {
                    const date = localDay(new Date(year, index, i + 1).getTime());
                    return <button key={date} aria-label={date} aria-pressed={date === value} data-today={date === localDay(Date.now())}
                        onClick={() => { onChange(date); setOpen(false); }}>{i + 1}</button>;
                })}
            </div>
            <div className="vc-notify-calendar-footer">
                <button onClick={() => { onChange(""); setOpen(false); }}>Toutes les dates</button>
                <button onClick={() => { onChange(localDay(Date.now())); setOpen(false); }}>Aujourd’hui</button>
            </div>
        </div>}
    </div>;
}, { noop: true });

function clearLogs() {
    account.logs = [];
    for (const session of sessions.values()) delete session.logId;
    save();
}

const History = ErrorBoundary.wrap(({ initialUser = "" }: { initialUser?: string; }) => {
    useRevision();
    const [userId, setUserId] = React.useState(initialUser);
    const [action, setAction] = React.useState("");
    const [day, setDay] = React.useState("");
    const [limit, setLimit] = React.useState(50);
    const people = new Map(Object.entries(account.people).map(([id, person]) => [id, person.name]));
    account.logs.forEach(log => { if (!people.has(log.userId)) people.set(log.userId, log.name); });
    const logs = account.logs.filter(log => (!userId || log.userId === userId) && (!action || log.action === action) && (!day || localDay(log.at) === day)).slice().reverse();
    return <div className="vc-notify-panel vc-notify-history-panel">
        <div className="vc-notify-toolbar">
            <div className="vc-notify-filter"><AnchoredSelect
                placeholder="Filtrer par personne"
                options={[{ value: "", label: "Toutes les personnes" }, ...[...people].map(([id, name]) => ({ value: id, label: name }))]}
                select={value => { setUserId(value); setLimit(50); }}
                isSelected={value => value === userId}
                serialize={String}
                closeOnSelect={true}
            /></div>
            <div className="vc-notify-filter"><AnchoredSelect
                placeholder="Filtrer par action"
                options={[{ value: "", label: "Toutes les actions" }, ...Object.entries(actions).map(([key, label]) => ({ value: key, label }))]}
                select={value => { setAction(value); setLimit(50); }}
                isSelected={value => value === action}
                serialize={String}
                closeOnSelect={true}
            /></div>
            <DateFilter value={day} onChange={value => { setDay(value); setLimit(50); }} />
            <Button variant="secondary" size="small" onClick={() => { setUserId(""); setAction(""); setDay(""); setLimit(50); }}>Réinitialiser</Button>
            <Button variant="dangerPrimary" size="small" onClick={clearLogs}>Clear</Button>
        </div>
        <div className="vc-notify-history">
            {logs.slice(0, limit).map(log => <article key={log.id} className="vc-notify-card vc-notify-log">
                <div className="vc-notify-person">
                    {log.avatar && <img className="vc-notify-avatar" src={log.avatar} alt="" />}
                    <div><strong>{log.name}</strong><span className="vc-notify-muted"><ActionLabel entry={log} /></span></div>
                    <time className="vc-notify-muted" dateTime={new Date(log.at).toISOString()}>{new Date(log.at).toLocaleString()}</time>
                </div>
                <p>{entryBody(log)}</p>
                {(log.start != null || log.end != null || log.interrupted) && <div className="vc-notify-dates">
                    <span>Début : {log.start != null ? new Date(log.start).toLocaleString() : "non observé"}</span>
                    <span>Fin : {log.end != null ? new Date(log.end).toLocaleString() : log.interrupted ? "non observée" : "en cours d’observation"}</span>
                    {log.start != null && log.end != null && <span>Durée : {durationText(log.end - log.start)}</span>}
                    {log.open && log.start != null && <span>Écoulé : {durationText(Date.now() - log.start)}</span>}
                </div>}
            </article>)}
            {!logs.length && <div className="vc-notify-empty">Aucun événement pour ces filtres. Les prochaines actions sélectionnées apparaîtront ici.</div>}
        </div>
        {logs.length > limit && <Button variant="secondary" onClick={() => setLimit(limit + 50)}>Afficher 50 événements de plus</Button>}
    </div>;
}, { noop: true });

const NotifyPanel = ErrorBoundary.wrap(() => {
    const [tab, setTab] = React.useState("people");
    React.useEffect(() => { ensureAccount(); }, []);
    return <div className="vc-notify-panel">
        <div className="vc-notify-toolbar">
            <Button variant={tab === "people" ? "primary" : "secondary"} onClick={() => setTab("people")}>Personnes</Button>
            <Button variant={tab === "history" ? "primary" : "secondary"} onClick={() => setTab("history")}>Historique</Button>
            <Button variant="secondary" onClick={testNotification}>Tester une notification</Button>
        </div>
        {tab === "people" ? <PersonSettings /> : <History />}
    </div>;
}, { noop: true });

function openHistory(userId = "") {
    if (!ensureAccount()) return;
    openModal(props => <LogsWindow onClose={props.onClose} userId={userId} />);
}

function openPreferences() {
    openModal(props => <Modal {...props} size="lg" title="Réglages notify"><NotifyPanel /></Modal>);
}

const LogsWindow = ErrorBoundary.wrap(({ onClose, userId }: { onClose: () => void; userId: string; }) => (
    <div className="vc-notify-window" role="dialog" aria-modal="true" aria-label="Logs"
        onPointerDown={event => event.stopPropagation()}
        onMouseDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}>
        <header className="vc-notify-window-header">
            <h2>Logs</h2>
            <button className="vc-notify-icon-button" title="Réglages notify" aria-label="Réglages notify" onClick={openPreferences}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="m10 2-.5 3-2 .9-2.7-1.1-2 3.4 2.2 2v2.6l-2.2 2 2 3.4 2.7-1.1 2 .9.5 3h4l.5-3 2-.9 2.7 1.1 2-3.4-2.2-2v-2.6l2.2-2-2-3.4-2.7 1.1-2-.9L14 2Z" /><circle cx="12" cy="11.5" r="3" />
                </svg>
            </button>
            <button className="vc-notify-icon-button" aria-label="Fermer Logs" onClick={onClose}>×</button>
        </header>
        <div className="vc-notify-window-body"><History initialUser={userId} /></div>
    </div>
), { noop: true });

const HeaderBell = ErrorBoundary.wrap(() => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2a1 1 0 0 1 1 1v.1a6 6 0 0 1 5 5.9v4l2 3v2H4v-2l2-3V9a6 6 0 0 1 5-5.9V3a1 1 0 0 1 1-1Zm-2 18h4a2 2 0 0 1-4 0Z" />
    </svg>
), { noop: true });
const HistoryIndicator = ErrorBoundary.wrap(() => {
    useRevision();
    const hasVisibleNotifications = useHasVisibleAnimatedNotifications("user-changes");
    if (!enabled) return null;
    return <span className="vc-tools-header-item vc-tools-logs">
        {hasVisibleNotifications && <button type="button" className="vc-notify-clear" aria-label="clear — Fermer toutes les notifications" onClick={clearNotifications}>clear</button>}
        <HeaderBarIcon icon={HeaderBell} tooltip="Logs" onClick={() => openHistory()} />
    </span>;
}, { noop: true });

function interruptObservation() {
    generation++;
    scheduled = false;
    snapshots.clear();
    interruptSessions(account, sessions);
    save();
}

function rebase() {
    interruptObservation();
    paused = false;
    scheduleScan();
}

export default definePlugin({
    name: "NotifyUserChanges",
    description: "",
    authors: [ofau, najette],
    settings,
    contextMenus: { "user-context": userMenu },
    patches: [{
        find: '?"BACK_FORWARD_NAVIGATION":',
        replacement: {
            match: /(trailing:.{0,150}?children:\[)/,
            replace: "$1$self.renderIndicator(),"
        }
    }],
    renderIndicator() {
        return <HistoryIndicator key="vc-notify-history-indicator" />;
    },
    start() {
        startUpdater("NotifyUserChanges", "NotifyUserChanges");
        enabled = true;
        paused = false;
        generation++;
        ensureAccount();
        for (const store of [UserStore, PresenceStore, VoiceStateStore, GuildMemberStore, GuildStore]) store.addChangeListener(scheduleScan);
        scheduleScan();
        refreshTimer = setInterval(refresh, 10_000);
    },
    stop() {
        stopUpdater();
        enabled = false;
        clearNotifications();
        for (const store of [UserStore, PresenceStore, VoiceStateStore, GuildMemberStore, GuildStore]) store.removeChangeListener(scheduleScan);
        clearInterval(refreshTimer);
        refreshTimer = undefined;
        interruptObservation();
    },
    flux: {
        CONNECTION_CLOSED() { paused = true; interruptObservation(); },
        CONNECTION_OPEN: rebase,
        CONNECTION_RESUMED: rebase,
        LOGOUT() {
            paused = true;
            clearNotifications();
            interruptObservation();
            ownerId = undefined;
            account = { people: {}, logs: [] };
            refresh();
        }
    }
});
