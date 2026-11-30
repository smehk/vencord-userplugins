/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { useSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { OpenExternalIcon } from "@components/Icons";
import definePlugin from "@utils/types";
import type { Stream } from "@vencord/discord-types";
import { ParticipantType } from "@vencord/discord-types/enums";
import { findByCodeLazy } from "@webpack";
import { ChannelRTCStore, FluxDispatcher, PopoutActions, PopoutWindowStore, SelectedChannelStore, showToast, Tooltip, UserStore, useStateFromStores } from "@webpack/common";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

interface TileProps {
    channel: { id: string; };
    participantId: string;
    participantType: ParticipantType;
    stream?: Stream;
    inCall: boolean;
    hasVideo: boolean;
    isHovered?: boolean;
    popoutType?: string;
}

const players = new Map<string, { channelId: string; participantId: string; camera: boolean; opening: boolean; }>();
const stopWatching = findByCodeLazy('type:"STREAM_CLOSE"', "canShowFeedback:");
const stopSharing = findByCodeLazy('type:"STREAM_STOP",streamKey:', "appContext:");
const windowKey = (channelId: string, streamKey: string) => `DISCORD_CALL_TILE_POPOUT_${channelId}_${streamKey}`;
const stopPropagation = (event: { stopPropagation(): void; }) => event.stopPropagation();

async function openPlayer({ channel, participantId, participantType }: TileProps) {
    if (SelectedChannelStore.getVoiceChannelId() !== channel.id) return;
    const key = windowKey(channel.id, participantId);
    if (players.get(key)?.opening) return;
    const player = { channelId: channel.id, participantId, camera: participantType === ParticipantType.USER, opening: true };
    players.set(key, player);
    try {
        // Discord focuses an existing window when it receives the same key.
        await FluxDispatcher.dispatch({ type: "CALL_TILE_POPOUT_WINDOW_OPEN", channelId: channel.id, participantId });
        if (players.get(key) !== player) {
            if (!players.has(key) && PopoutWindowStore.getWindowOpen(key)) PopoutActions.close(key);
            return;
        }
        if (!PopoutWindowStore.getWindowOpen(key)) throw new Error("Popout unavailable");
        if (!ChannelRTCStore.isParticipantPoppedOut(channel.id, participantId))
            await FluxDispatcher.dispatch({ type: "CHANNEL_RTC_POPOUT_PARTICIPANT", channelId: channel.id, participantId });
        player.opening = false;
        pruneClosedWindows();
        pruneInactiveCameras();
    } catch {
        if (players.get(key) === player) {
            closePlayer(key);
            showToast({ text: "Impossible d’ouvrir le lecteur réduit.", variant: "critical" });
        }
    }
}

function closePlayer(key: string) {
    if (players.delete(key)) PopoutActions.close(key);
}

function stopPlayer(tile: TileProps, ownerId: string) {
    const { participantId: streamKey, channel } = tile;
    if (tile.participantType === ParticipantType.USER) {
        closePlayer(windowKey(channel.id, streamKey));
        return;
    }
    try {
        if (ownerId === UserStore.getCurrentUser()?.id) stopSharing(streamKey, false);
        else stopWatching(streamKey, false);
    } catch {
        showToast({ text: "Impossible d’arrêter le stream.", variant: "critical" });
    } finally {
        closePlayer(windowKey(channel.id, streamKey));
    }
}

function pruneClosedWindows() {
    for (const [key, player] of players) {
        if (!player.opening && !PopoutWindowStore.getWindowOpen(key)) players.delete(key);
    }
}

function pruneInactiveCameras() {
    for (const [key, player] of players) {
        if (!player.camera || player.opening) continue;
        const participant = ChannelRTCStore.getParticipant(player.channelId, player.participantId);
        if (participant?.type === ParticipantType.USER && participant.voiceState?.selfVideo) continue;
        FluxDispatcher.wait(() => {
            if (players.get(key) === player) closePlayer(key);
        });
    }
}

function closeStream({ streamKey }: { streamKey?: string; }) {
    if (!streamKey) return;
    FluxDispatcher.wait(() => {
        for (const [key, player] of players) {
            if (key === windowKey(player.channelId, streamKey)) closePlayer(key);
        }
    });
}

const LaunchButton = ErrorBoundary.wrap(({ tile }: { tile: TileProps; }) => {
    const { enabled } = useSettings(["plugins.StreamPopout.enabled"]).plugins.StreamPopout;
    if (!enabled) return null;
    const launchLabel = tile.participantType === ParticipantType.USER
        ? "Ouvrir cette caméra dans un lecteur réduit"
        : "Ouvrir ce stream dans un lecteur réduit";
    return <Tooltip text={launchLabel}>
        {props => <button
            {...props}
            type="button"
            className="vc-stream-popout-launch vc-stream-popout-button"
            data-hovered={tile.isHovered}
            aria-label={launchLabel}
            onMouseDown={stopPropagation}
            onDoubleClick={stopPropagation}
            onKeyDown={stopPropagation}
            onClick={event => {
                event.stopPropagation();
                props.onClick?.();
                void openPlayer(tile);
            }}
        ><OpenExternalIcon width={18} height={18} aria-hidden="true" /></button>}
    </Tooltip>;
}, { noop: true });

const PlayerControls = ErrorBoundary.wrap(({ tile }: { tile: TileProps; }) => {
    const camera = tile.participantType === ParticipantType.USER;
    const ownerId = tile.stream?.ownerId ?? tile.participantId;
    const name = useStateFromStores([UserStore], () => {
        const user = UserStore.getUser(ownerId);
        return user?.globalName || user?.username || (camera ? "Caméra" : "Partage d’écran");
    }, [ownerId, camera]);
    const stopLabel = camera ? "Fermer le lecteur de la caméra" : ownerId === UserStore.getCurrentUser()?.id ? "Arrêter mon partage d’écran" : "Arrêter de regarder le stream";

    return <div className="vc-stream-popout-controls" data-hovered={tile.isHovered}>
        <span className="vc-stream-popout-name">{name}</span>
        <div className="vc-stream-popout-actions" onMouseDown={stopPropagation} onClick={stopPropagation}
            onDoubleClick={stopPropagation} onKeyDown={stopPropagation}>
            <button className="vc-stream-popout-button vc-stream-popout-stop" type="button" aria-label={stopLabel} title={stopLabel}
                onClick={() => stopPlayer(tile, ownerId)}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path fillRule="evenodd" d="M5 3a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5Zm4.3 3.3a1 1 0 0 0-1.4 1.4l2.3 2.3-2.3 2.3a1 1 0 0 0 1.4 1.4l2.7-2.3 2.3 2.3a1 1 0 0 0 1.4-1.4L13.4 10l2.3-2.3a1 1 0 0 0-1.4-1.4L12 8.6 9.3 6.3Z" />
                    <path d="M11 17h2v3h3a1 1 0 0 1 0 2H8a1 1 0 0 1 0-2h3v-3Z" />
                </svg>
            </button>
            <button className="vc-stream-popout-button" type="button" aria-label="Basculer en plein écran" title="Plein écran"
                onClick={event => {
                    const { ownerDocument: doc } = event.currentTarget;
                    const action = doc.fullscreenElement ? doc.exitFullscreen() : (doc.getElementById("app-mount") ?? doc.documentElement).requestFullscreen();
                    void action.catch(() => showToast({ text: "Le plein écran est indisponible.", variant: "critical" }));
                }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" strokeLinejoin="round" />
                </svg>
            </button>
        </div>
    </div>;
}, { noop: true });

export default definePlugin({
    name: "StreamPopout",
    description: "Ouvre les partages d’écran et les caméras dans des lecteurs indépendants.",
    authors: [ofau, najette],
    restartNeeded: true,
    patches: [{
        find: '.displayName="CallTileOverlay"',
        all: true,
        group: true,
        replacement: [
            {
                match: /(\.memo\((\i)=>\{)(?=let\{idle:\i,title:\i,width:\i,focused:)/,
                replace: "$1const vcStreamPopoutProps=$2;"
            },
            {
                match: /(return\(0,\i\.jsxs\)\("div",\{className:\i\(\)\(\i\.\i,\{\[\i\.\i\]:\i,\[\i\.\i\]:\i\}\),children:\[)(?=\(0,\i\.jsx\)\("div",\{className:\i\(\)\(\i\.\i,\{\[\i\.\i\]:\i<\d+\}\),children:)/,
                replace: "const vcStreamPlayer=$self.renderPlayer(vcStreamPopoutProps);if(vcStreamPlayer)return vcStreamPlayer;$1$self.renderButton(vcStreamPopoutProps),"
            }
        ]
    }],

    renderButton(tile: TileProps) {
        if (tile.popoutType !== "CALL_TILE" && tile.inCall && tile.hasVideo
            && (tile.participantType === ParticipantType.STREAM || tile.participantType === ParticipantType.USER))
            return <LaunchButton tile={tile} />;
        return null;
    },

    renderPlayer(tile: TileProps) {
        if (tile.popoutType === "CALL_TILE" && players.has(windowKey(tile.channel.id, tile.participantId)))
            return <PlayerControls tile={tile} />;
        return null;
    },

    start() {
        startUpdater("StreamPopout", "StreamPopout");
        PopoutWindowStore.addChangeListener(pruneClosedWindows);
        ChannelRTCStore.addChangeListener(pruneInactiveCameras);
    },

    stop() {
        stopUpdater();
        PopoutWindowStore.removeChangeListener(pruneClosedWindows);
        ChannelRTCStore.removeChangeListener(pruneInactiveCameras);
        for (const key of players.keys()) closePlayer(key);
    },

    flux: {
        STREAM_DELETE: closeStream,
        STREAM_STOP: closeStream,
        STREAM_CLOSE: closeStream,
        VOICE_CHANNEL_SELECT({ channelId }: { channelId?: string; }) {
            FluxDispatcher.wait(() => {
                for (const [key, player] of players) {
                    if (player.channelId !== channelId) closePlayer(key);
                }
            });
        },
        POPOUT_WINDOW_CLOSE({ key }: { key: string; }) {
            players.delete(key);
        },
        LOGOUT() {
            players.clear();
        }
    }
});
