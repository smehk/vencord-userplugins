/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { plugins } from "@api/PluginManager";
import { definePluginSettings, SettingsStore } from "@api/Settings";
import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { CogWheel } from "@components/Icons";
import { openPluginModal } from "@components/settings";
import definePlugin, { OptionType } from "@utils/types";
import { ContextMenuApi, Menu, Modal, openModal, ReactDOM, useLayoutEffect, useRef, UserStore, useState } from "@webpack/common";
import type { CSSProperties } from "react";

import { ColorPicker, hexColor } from "./ColorPicker";
import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

const nativeGreen = "#43a25a";
const settings = definePluginSettings({
    sidebar: { type: OptionType.BOOLEAN, description: "Afficher l’anneau dans la liste des salons.", default: true },
    connected: { type: OptionType.BOOLEAN, description: "Afficher l’anneau sous Voix connectée.", default: true },
    call: { type: OptionType.BOOLEAN, description: "Afficher l’anneau dans les appels, y compris en MP.", default: true },
    profile: { type: OptionType.BOOLEAN, description: "Afficher l’anneau autour de ma photo de profil en bas à gauche.", default: true },
    halo: { type: OptionType.BOOLEAN, description: "Afficher un halo lumineux autour des anneaux de parole.", default: true },
    sidebarName: { type: OptionType.BOOLEAN, description: "Colorer le pseudo dans la liste des salons quand la personne parle.", default: false },
    defaultColor: { type: OptionType.CUSTOM, default: nativeGreen },
    colors: { type: OptionType.CUSTOM, default: {} as Record<string, string> },
    controls: { type: OptionType.COMPONENT, component: ErrorBoundary.wrap(() => <Controls />, { noop: true }) },
});

type Surface = "sidebar" | "connected" | "call";

function getColor(userId?: string) {
    const { colors, defaultColor } = settings.store;
    const color = userId && colors[userId];
    if (color && hexColor.test(color)) return color;
    return hexColor.test(defaultColor) ? defaultColor : nativeGreen;
}

function removeOverride(userId: string) {
    const colors = { ...settings.store.colors };
    delete colors[userId];
    settings.store.colors = colors;
}

function openPicker(userId?: string) {
    const initial = (userId && settings.store.colors[userId]) || settings.store.defaultColor;
    function save(color: string) {
        if (userId) settings.store.colors = { ...settings.store.colors, [userId]: color };
        else settings.store.defaultColor = color;
    }

    function Editor({ onClose }: { onClose: () => void; }) {
        const [color, setColor] = useState(initial);
        return <>
            <ColorPicker initial={initial} onChange={setColor} />
            <div className="vc-speaking-colors-row">
                <Button onClick={() => { save(color); onClose(); }}>Enregistrer</Button>
                <Button variant="secondary" onClick={onClose}>Annuler</Button>
            </div>
        </>;
    }

    openModal(props => <Modal {...props} title="Changer la couleur"><Editor onClose={props.onClose} /></Modal>);
}

function Controls() {
    const { defaultColor, colors } = settings.use(["defaultColor", "colors"]);
    return <div>
        <div className="vc-speaking-colors-row">
            <span className="vc-speaking-colors-swatch" style={{ color: defaultColor }} />
            <Button onClick={() => openPicker()}>Couleur par défaut</Button>
            <Button variant="secondary" onClick={() => { settings.store.defaultColor = nativeGreen; }}>Réinitialiser</Button>
        </div>
        {Object.entries(colors).map(([id, color]) => <div key={id} className="vc-speaking-colors-row">
            <span className="vc-speaking-colors-swatch" style={{ color }} />
            <Button variant="secondary" onClick={() => openPicker(id)}>{UserStore.getUser(id)?.username ?? id}</Button>
            <Button variant="secondary" onClick={() => removeOverride(id)}>Réinitialiser</Button>
        </div>)}
    </div>;
}

function SpeakingMenuLabel() {
    const label = useRef<HTMLSpanElement>(null);
    const [row, setRow] = useState<HTMLElement | null>(null);

    useLayoutEffect(() => {
        const host = label.current?.closest<HTMLElement>('[role="menuitem"], [id$="-vc-speaking-colors"]');
        if (host) setRow(host);
    }, []);

    return <span ref={label} className="vc-speaking-colors-menu-label">
        <span className="vc-speaking-colors-wheel" aria-hidden="true" />
        <span>Changer la couleur</span>
        {row && ReactDOM.createPortal(
            <button
                type="button"
                className="vc-speaking-colors-menu-settings"
                aria-label="Paramètres de SpeakingColors"
                onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
                }}
                onClick={event => {
                    event.stopPropagation();
                    ContextMenuApi.closeContextMenu();
                    openPluginModal(plugins.SpeakingColors);
                }}
            >
                <CogWheel width={16} height={16} aria-hidden="true" />
            </button>,
            row
        )}
    </span>;
}

const userMenu: NavContextMenuPatchCallback = (children, { user }) => {
    if (!user?.id) return;
    children.push(<Menu.MenuItem
        id="vc-speaking-colors"
        label={<SpeakingMenuLabel />}
        action={() => openPicker(user.id)}
    />);
};

function useColor(surface: Surface, id: string) {
    const store = settings.use([surface, "defaultColor", "colors", "sidebarName", "halo"]);
    return {
        color: store.colors[id] ?? store.defaultColor,
        ring: store[surface],
        halo: store.halo,
        name: surface === "sidebar" && store.sidebarName,
    };
}

function ringStyle(style: CSSProperties, { color, ring, halo }: ReturnType<typeof useColor>, speaking = false, surface: Surface = "sidebar", outside = surface === "sidebar"): CSSProperties {
    const { boxShadow } = style;
    const hasNativeRing = boxShadow && /var\(--status-speaking\)|Highlight/.test(boxShadow);
    if (!hasNativeRing && !speaking) return style;
    if (!ring) return { ...style, boxShadow: "none" };

    const outline = hasNativeRing
        ? boxShadow.replace(/var\(--status-speaking\)|Highlight/g, color)
        : "inset 0 0 0 1.5px " + color;
    if (!halo) return { ...style, boxShadow: outline };
    const tint = "color-mix(in srgb, " + color + " 65%, transparent)";
    const glow = outside ? "0 0 5px " + tint : "inset 0 0 " + (surface === "call" ? "12px 2px " : "6px 1px ") + tint;
    return { ...style, boxShadow: outline + ", " + glow };
}


let speakingStyle: HTMLStyleElement | undefined;

function refreshSpeakingStyle() {
    if (!speakingStyle) return;
    const { sidebar, sidebarName, defaultColor, colors, halo, profile } = settings.store;
    const row = ':is([class^="voiceUser_"],[class*=" voiceUser_"])';
    const active = ':is([class*="speaking_"],[class*="nameSpeaking_"],[class*="usernameSpeaking_"],[class*="avatarSpeaking_"])';
    const avatar = ':is([class^="avatar_"],[class*=" avatar_"])';
    const name = ':is([class^="username_"],[class*=" username_"],[class^="name_"],[class*=" name_"])';
    const list = ':is([data-list-id^="channels"],[class*="containerDefault_"])';
    const speaking = list + " " + row + ":is(" + active + ",:has(" + active + "))";

    const perUser = Object.entries(colors).filter(([id, color]) => /^\d+$/.test(id) && hexColor.test(color))
        .map(([id, color]) => list + " " + row + ':is([data-user-id="' + id + '"],:has([data-user-id="' + id
            + '"],[src*="/avatars/' + id + '/"],[style*="/avatars/' + id + '/"])) { --vc-sidebar-speaking-color: '
            + color + "; }").join("\n");
    const color = hexColor.test(defaultColor) ? defaultColor : nativeGreen;
    const token = "var(--vc-sidebar-speaking-color)";
    const glow = halo ? ", 0 0 5px color-mix(in srgb, " + token + " 65%, transparent)" : "";
    const shadow = sidebar ? "inset 0 0 0 1.5px " + token + glow : "none";

    // The account avatar shares Discord's native speaking shadow with other avatar components.
    const profileAvatar = ':is([class^="accountPopoutButtonWrapper_"],[class*=" accountPopoutButtonWrapper_"])';
    const currentUserId = UserStore.getCurrentUser()?.id;
    const selectedProfileColor = currentUserId ? colors[currentUserId] : undefined;
    const profileColor = selectedProfileColor && hexColor.test(selectedProfileColor) ? selectedProfileColor : color;
    const profileShadow = profileAvatar + ' [style*="--status-speaking"]';
    const profileRules = [
        profileAvatar + " { --status-speaking: " + (profile ? profileColor : "transparent") + "; --vc-speaking-color: " + profileColor + "; }",
        ...(!profile ? [profileShadow + " { box-shadow: none !important; }"] : []),
        ...(profile && halo ? [profileShadow + " { box-shadow: inset 0 0 0 2px " + profileColor
            + ", inset 0 0 6px 1px color-mix(in srgb, " + profileColor + " 65%, transparent) !important; }"] : []),
    ];

    speakingStyle.textContent = [
        // Covers every place that uses Discord's green without saying who is speaking.
        ":is(.theme-dark, .theme-light, .theme-darker, .theme-midnight) { --status-speaking: " + color + " !important; }",
        ...profileRules,
        list + " " + row + " { --vc-sidebar-speaking-color: " + color + "; }",
        perUser,
        speaking + " " + avatar + ':not([style*="--vc-sidebar-ring-handled"]) { box-shadow: ' + shadow + " !important; }",
        ...(sidebarName ? [speaking + " " + name + ":not([data-vc-speaking-name]) { color: " + token + " !important; }"] : []),
    ].join("\n");
}

export default definePlugin({
    name: "SpeakingColors",
    description: "Personnalise les couleurs de parole partout dans Discord.",
    authors: [ofau, najette],
    settings,
    restartNeeded: true,

    contextMenus: { "user-context": userMenu },
    flux: { CONNECTION_OPEN: refreshSpeakingStyle, CURRENT_USER_UPDATE: refreshSpeakingStyle },

    start() {
        startUpdater("SpeakingColors", "SpeakingColors");
        speakingStyle = document.createElement("style");
        document.head.append(speakingStyle);
        refreshSpeakingStyle();
        SettingsStore.addPrefixChangeListener("plugins.SpeakingColors", refreshSpeakingStyle);
    },

    stop() {
        stopUpdater();
        SettingsStore.removePrefixChangeListener("plugins.SpeakingColors", refreshSpeakingStyle);
        speakingStyle?.remove();
        speakingStyle = undefined;
    },

    patches: [
        {
            find: /maxInnerSpreadRadius:3\}\);return\(0,\i\.jsx\)\(\i\.\i,\{targetElementRef:/,
            replacement: {
                match: /(\i)=((?:\(0,\i\.\i\))\(\{voiceStatus:[^;]{1,170}?,voiceDb:\i,spreadDirection:\i\.\i\.INSET_ONLY,maxInnerSpreadRadius:3\}\));(?=return\(0,\i\.jsx\)\(\i\.\i,\{targetElementRef:\i,user:(\i),guildId:)/,
                replace: '$1=$self.useRing($2,"connected",$3.id);',
            },
        },
        {
            find: /userNameClassName:\i=\i\.\i/,
            group: true,
            replacement: [
                {
                    match: /(\i=\(0,\i\.\i\)\((\i)\.id\),)(\i)=(\(0,\i\.\i\)\(\{voiceStatus:\(0,\i\.\i\)\((\i),\i\),voiceDb:\i,\.\.\.\i\?\{spreadDirection:\i\.\i\.INSET_ONLY,maxInnerSpreadRadius:3\}:\{\}\}\)),/,
                    replace: '$1vcSidebarColors=$self.useColor("sidebar",$2.id),$3=$self.sidebarRingStyle($4,vcSidebarColors,$5),',
                },
                {
                    match: /(\{\[\i\.\i\]:(!\i&&!\i&&\i),\[\i\.\i\]:\i\}\)),children:(?=\[\i\?\?\i\.\i\.getName\(\i\),)/,
                    replace: "$1,'data-vc-speaking-name':vcSidebarColors.name?\"\":void 0,style:vcSidebarColors.name&&$2?{color:vcSidebarColors.color}:void 0,children:",
                },
            ],
        },
        {
            find: '.displayName="CallTileOverlay"',
            all: true,
            group: true,
            replacement: [
                {
                    match: /(\(\)=>\i\.type===\i\.\i\.USER\?\i\.\i\.getVoiceVolume\((\i)\.id\):-1\/0\),\i=)(\(0,\i\.\i\)\(\{voiceStatus:[^{}]{1,170},voiceDb:\i,spreadDirection:\i\.\i\.INSET_ONLY,maxInnerSpreadRadius:4\}\))/,
                    replace: '$1$self.useRing($3,"call",$2.id)',
                },
                {
                    match: /(stream:\i\.type===\i\.\i\.STREAM\?\i\.stream:null\}\),\i&&!\i\?\(0,\i\.jsx\)\("div",\{className:\i\(\)\(\i\.\i,\{\[\i\.\i\]:!\i&&\(\i\|\|null!=\i\)\}\),style:)\i\|\|(\i\?void 0:\i)/,
                    replace: "$1$2",
                },
            ],
        },
        {
            // Round avatars in calls, including DMs.
            find: /\{userId:\i,size:\i,voiceStatus:\i,muted:\i=!1/,
            replacement: {
                match: /(?<=\{userId:(\i),size:\i,voiceStatus:.{0,600}?\i=)\(0,\i\.\i\)\(\{voiceStatus:\i,voiceDb:\i\}\)/,
                replace: '$self.useRing($&,"call",$1,true)',
            },
        },
        {
            // The avatar shared by the rest of Discord.
            find: /\{src:\i,voiceStatus:\i,className:\i,voiceDb:\i=-1\/0/,
            replacement: {
                match: /(?<=\{src:(\i),voiceStatus:\i,className:\i,voiceDb:.{0,100}?\i=)\(0,\i\.\i\)\(\{voiceStatus:\i,voiceDb:\i,spreadDirection:\i\.\i\.INSET_ONLY,maxInnerSpreadRadius:4,\.\.\.\i\}\)/,
                replace: "$self.avatarRing($&,$1)",
            },
        },
        {
            // Overlay
            find: "hideIfVolumeMissing:!0",
            replacement: {
                match: /(?<=locked:\i=!1,user:(\i),nick:.{0,6000}?\(0,\i\.jsxs\)\(\i\.\i,\{)(?=innerRef:\i,className:\i\(\)\(\i\.\i,\{\[\i\.\i\]:\i,\[\i\.\i\]:\i,\[\i\.\i\]:!\i)/g,
                replace: "style:$self.speakerStyle($1.id),",
            },
        },
        {
            // List of the people speaking
            find: /src:\i\?\?\i\.user\.getAvatarURL\(\i\.guild_id,24\)/,
            replacement: {
                match: /(?=onContextMenu:\i,children:\(0,\i\.jsx\)\(\i\.\i,\{src:\i\?\?(\i)\.user\.getAvatarURL\(\i\.guild_id,24\),[^{}]{0,150}voiceStatus:)/,
                replace: "style:$self.speakerStyle($1.id),",
            },
        },
    ],

    useColor,
    sidebarRingStyle(style: CSSProperties, colors: ReturnType<typeof useColor>, speaking: boolean) {
        return { ...ringStyle(style, colors, speaking), "--vc-sidebar-ring-handled": 1 };
    },

    useRing(style: CSSProperties, surface: Surface, id: string, outside?: boolean) {
        return ringStyle(style, useColor(surface, id), false, surface, outside);
    },

    // Not a hook, because Discord shows too many avatars for each one to watch the settings.
    avatarRing(style: CSSProperties, src?: string | null): CSSProperties {
        if (!style.boxShadow?.includes("var(--status-speaking)")) return style;
        const id = /\/(?:users|avatars)\/(\d+)\//.exec(src ?? "")?.[1];
        // Without an ID in the address, such as for default avatars, speakerStyle may give the color.
        const color = id && Object.hasOwn(settings.store.colors, id) ? getColor(id) : "var(--vc-speaking-color, " + getColor() + ")";
        const glow = settings.store.halo ? ", inset 0 0 6px 1px color-mix(in srgb, var(--status-speaking) 65%, transparent)" : "";
        return { ...style, "--status-speaking": color, boxShadow: style.boxShadow + glow } as CSSProperties;
    },

    // The overlay also draws an outline with Discord's --green-300.
    speakerStyle(id: string) {
        const color = getColor(id);
        return { "--vc-speaking-color": color, "--green-300": color } as CSSProperties;
    },
});
