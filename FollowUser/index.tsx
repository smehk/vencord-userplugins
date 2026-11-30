/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin, { OptionType } from "@utils/types";
import { User } from "@vencord/discord-types";
import { findByPropsLazy, findComponentByCodeLazy } from "@webpack";
import { ChannelStore, Menu, PermissionsBits, PermissionStore, React, SelectedChannelStore, showToast, UserStore, VoiceStateStore } from "@webpack/common";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

const ChannelActions = findByPropsLazy("selectVoiceChannel", "disconnect") as {
    selectVoiceChannel(channelId: string): void | Promise<void>;
    disconnect(): void | Promise<void>;
};
const settings = definePluginSettings({
    followLeave: {
        type: OptionType.BOOLEAN,
        description: "Quitter le vocal quand la personne suivie quitte le sien",
        default: false
    },
    retryWhenAvailable: {
        type: OptionType.BOOLEAN,
        description: "Rejoindre automatiquement le salon plein dès qu'une place se libère",
        default: true
    },
    returnWhenMoved: {
        type: OptionType.BOOLEAN,
        description: "Revenir vers la personne suivie après un changement de ton salon (même manuel)",
        default: false
    }
});
const HeaderBarIcon = findComponentByCodeLazy(".HEADER_BAR_BADGE_BOTTOM,", 'position:"bottom"');
const listeners = new Set<() => void>();
let followedId = "";
let pendingChannel = "";
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let waitingChannel = "";
let lastNotice = "";
let lastNoticeTime = 0;
let lastReturnTime = 0;

function notify(text: string, variant: "default" | "success" | "critical" = "critical") {
    try {
        if (text === lastNotice && Date.now() - lastNoticeTime < 4000) return;
        lastNotice = text;
        lastNoticeTime = Date.now();
        showToast({ text, variant, position: "top", duration: 3000 });
    } catch { }
}

function setFollowed(userId: string) {
    generation++;
    clearTimeout(timer);
    clearTimeout(pendingTimer);
    pendingChannel = "";
    waitingChannel = "";
    lastNotice = "";
    lastReturnTime = 0;
    followedId = userId;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

async function follow(targetLeft = false) {
    const requestGeneration = generation;
    try {
        if (!followedId) return;
        const channelId = VoiceStateStore.getVoiceStateForUser(followedId)?.channelId;
        if (!channelId) {
            waitingChannel = "";
            notify("FollowUser : la personne suivie n'est plus en vocal.", "default");
            if (targetLeft && settings.store.followLeave && SelectedChannelStore.getVoiceChannelId()) await ChannelActions.disconnect();
            return;
        }
        if (channelId === SelectedChannelStore.getVoiceChannelId()) {
            waitingChannel = "";
            return;
        }
        if (channelId === pendingChannel) return;
        waitingChannel = "";
        const channel = ChannelStore.getChannel(channelId);
        if (!channel || !channel.isGuildVocal()) {
            notify("FollowUser : seuls les salons vocaux de serveur accessibles sont pris en charge.");
            return;
        }
        const permissions = PermissionStore.computePermissions(channel);
        const can = (permission: bigint) => !!(permissions & PermissionsBits.ADMINISTRATOR) || (permissions & permission) === permission;
        if (!can(PermissionsBits.VIEW_CHANNEL) || !can(PermissionsBits.CONNECT)) {
            notify("FollowUser : tu n'as pas accès à ce salon vocal.");
            return;
        }
        const count = Object.keys(VoiceStateStore.getVoiceStatesForChannel(channelId) ?? {}).length;
        if (channel.userLimit > 0 && count >= channel.userLimit && !can(PermissionsBits.MOVE_MEMBERS)) {
            waitingChannel = channelId;
            notify("FollowUser : le salon est plein. Le suivi reste actif.");
            return;
        }
        pendingChannel = channelId;
        clearTimeout(pendingTimer);
        pendingTimer = setTimeout(() => {
            if (requestGeneration === generation) pendingChannel = "";
        }, 5000);
        await ChannelActions.selectVoiceChannel(channelId);
    } catch {
        if (requestGeneration === generation) {
            clearTimeout(pendingTimer);
            pendingChannel = "";
            notify("FollowUser : impossible de rejoindre le salon vocal.");
        }
    }
}

function toggleFollow(userId: string) {
    setFollowed(followedId === userId ? "" : userId);
    if (followedId) {
        const user = UserStore.getUser(followedId);
        notify(`FollowUser : tu suis maintenant ${user?.globalName || user?.username || followedId}.`, "success");
    }
    void follow();
}

const Heart = ErrorBoundary.wrap(({ size = 24 }: { size?: number; }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M12 21 3.5 12.7C-2 7.2 5.6-.5 12 6c6.4-6.5 14 1.2 8.5 6.7Z" />
    </svg>
), { noop: true });

const OutlineHeart = ErrorBoundary.wrap(({ size = 24 }: { size?: number; }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M12 21 3.5 12.7C-2 7.2 5.6-.5 12 6c6.4-6.5 14 1.2 8.5 6.7Z" />
    </svg>
), { noop: true });

const FollowIndicator = ErrorBoundary.wrap(() => {
    const userId = React.useSyncExternalStore(subscribe, () => followedId);
    if (!userId) return null;
    const user = UserStore.getUser(userId);
    return <span className="vc-tools-header-item vc-tools-follow"><HeaderBarIcon icon={Heart} tooltip={`Following ${user?.globalName || user?.username || userId}`} onClick={() => setFollowed("")} /></span>;
}, { noop: true });

const userMenu: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    try {
        if (!user || user.id === UserStore.getCurrentUser()?.id) return;
        const active = followedId === user.id;
        const color = active ? "#eb78b5" : "var(--text-muted)";
        const Icon = active ? Heart : OutlineHeart;
        const icon = ErrorBoundary.wrap(() => <span style={{ color, display: "flex" }}><Icon size={20} /></span>, { noop: true });
        children.push(
            <Menu.MenuItem id="vc-follow-user" label={<span style={{ color }}>{active ? "Unfollow user" : "Follow user"}</span>} icon={icon} leadingAccessory={{ type: "icon", icon }} action={() => toggleFollow(user.id)} />
        );
    } catch { }
};

export default definePlugin({
    name: "FollowUser",
    description: "Follow one user's voice channel changes. Click the heart in the title bar to stop.",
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
        return <FollowIndicator key="vc-follow-indicator" />;
    },
    flux: {
        VOICE_STATE_UPDATES({ voiceStates }: { voiceStates: { userId: string; channelId?: string | null; oldChannelId?: string | null; }[]; }) {
            try {
                if (!followedId) return;
                const changes = voiceStates.filter(state => state.channelId !== state.oldChannelId);
                const targetChanged = changes.some(state => state.userId === followedId);
                const targetLeft = changes.some(state => state.userId === followedId && state.oldChannelId && !state.channelId);
                const placeFreed = settings.store.retryWhenAvailable && waitingChannel && changes.some(state => state.oldChannelId === waitingChannel && state.channelId !== waitingChannel);
                const myId = UserStore.getCurrentUser()?.id;
                if (changes.some(state => state.userId === myId && state.channelId === pendingChannel)) {
                    clearTimeout(pendingTimer);
                    pendingChannel = "";
                }
                const moved = settings.store.returnWhenMoved && changes.some(state => state.userId === myId && state.oldChannelId && state.channelId && state.channelId !== VoiceStateStore.getVoiceStateForUser(followedId)?.channelId);
                if (!targetChanged && !placeFreed && !moved) return;
                const delay = moved && !targetChanged ? Math.max(150, 2000 - (Date.now() - lastReturnTime)) : 150;
                clearTimeout(timer);
                timer = setTimeout(() => {
                    if (moved) lastReturnTime = Date.now();
                    if (moved && !targetChanged && !SelectedChannelStore.getVoiceChannelId()) return;
                    void follow(targetLeft);
                }, delay);
            } catch { }
        },
        LOGOUT() {
            setFollowed("");
        }
    },
    start() {
        startUpdater("FollowUser", "FollowUser");
        setFollowed("");
    },
    stop() {
        stopUpdater();
        setFollowed("");
    }
});
