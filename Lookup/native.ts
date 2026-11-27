/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { IpcMainInvokeEvent } from "electron";

type RecordData = Record<string, unknown>;
type Section = "Messages" | "Mentions" | "Vocal" | "Médias" | "Streams" | "Identité";
type Preview = { url: string; width?: number; height?: number; filename?: string; proxy?: string; mime?: string; size?: number; kind: "image" | "video" | "gifvideo" | "klipy" | "audio"; };
type Row = { title: string; detail: string; date: string; link?: string; image?: string; group?: string; end?: string; previews?: Preview[]; markdown?: boolean; guildName?: string; channelName?: string; author?: { name: string; id: string; avatar?: string; }; channelId?: string; guildId?: string; messageId?: string; archive?: string; session?: { channel: string; guild: string; stream: boolean; minutes?: number; finish: string; ongoing: boolean; }; };

function object(value: unknown): value is RecordData {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): RecordData[] {
    return Array.isArray(value) ? value.filter(object).slice(0, 200) : [];
}

function text(value: unknown) {
    return typeof value === "string" ? value.slice(0, 4000) : "";
}

function mediaLink(value: unknown) {
    try {
        const url = new URL(text(value));
        if (url.protocol === "https:" && ["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname) && !url.username && !url.password) return url.href;
    } catch { /* A media item can have no URL. */ }
}

function preview(raw: unknown, hint: unknown, filename?: unknown, metadata?: RecordData): Preview[] {
    try {
        const url = new URL(text(raw));
        if (/^https:\/\/(?:www\.)?klipy\.com\/gifs\/[a-z0-9-]+\/?$/i.test(url.href)) return [{ url: url.pathname.split("/")[2], kind: "klipy" }];
        if (url.protocol !== "https:" || url.username || url.password ||
            !/^(?:static[12]?\.klipy\.com|cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d+\.discordapp\.net|media(?:\d+)?\.(?:tenor\.com|giphy\.com))$/.test(url.hostname)) return [];
        const type = text(hint).toLowerCase();
        const path = text(filename) || url.pathname;
        if (type.startsWith("audio/") || type === "audio" || type === "voice" || /\.(ogg|oga|opus|mp3|m4a|wav)$/i.test(path) || /\.(ogg|oga|opus)$/i.test(url.pathname)) return [{ url: url.href, kind: "audio" }];
        if (type === "gifv") return [{ url: url.href, kind: "gifvideo" }];
        if (type.startsWith("video") || /\.(mp4|mov|webm|m4v)$/i.test(path)) return [{
            url: url.href, kind: "video", filename: text(filename) || url.pathname.split("/").pop(),
            proxy: mediaLink(metadata?.proxy_url), mime: type.startsWith("video/") ? type : undefined,
            width: Number(metadata?.width) || undefined, height: Number(metadata?.height) || undefined,
            size: Number(metadata?.size) || undefined
        }];
        if (type.startsWith("image") || /\.(gif|png|jpe?g|webp|avif)$/i.test(path)) return [{ url: url.href, kind: "image" }];
    } catch { /* Ignore unavailable media. */ }
    return [];
}

function messagePreviews(item: RecordData) {
    const files = records(item.attachments).flatMap(f => preview(f.url ?? f.cdn_url, f.content_type, f.filename, f));
    const embeds = records(item.embeds).flatMap(e => {
        const video = object(e.video) ? e.video.proxy_url ?? e.video.url : e.video_url;
        const image = object(e.image) ? e.image.proxy_url ?? e.image.url : e.image_url ?? e.thumbnail_url;
        const clip = preview(video, e.type === "gifv" ? "gifv" : "video");
        return clip.length ? clip : preview(image, "image");
    });
    const links = (text(item.content).match(/https:\/\/[^\s<>]+/g) ?? []).flatMap(url => preview(url, ""));
    return [...new Map([...files, ...embeds, ...links.filter(p => p.kind !== "klipy" || !embeds.length)].map(p => [p.url, p])).values()].slice(0, 12);
}

function mentionAuthor(item: RecordData) {
    const author = object(item.author) ? item.author : {};
    const avatar = mediaLink(item.author_avatar_url ?? author.avatar_url);
    const name = text(author.username ?? item.author_username) || text(item.author);
    const id = text(item.author_id ?? author.id) || (avatar && new URL(avatar).pathname.match(/^\/avatars\/(\d{17,20})\//)?.[1]) || "";
    return name || id || avatar ? { name, id: /^\d{17,20}$/.test(id) ? id : "", avatar } : undefined;
}

function location(item: RecordData) {
    const guild = object(item.guild) ? item.guild.name : item.guild_name ?? item.guild;
    return [text(guild), text(item.channel_name)].filter(Boolean).join(" · ");
}

const identityLabels = new Map([
    ["username", "Pseudo"], ["global_name", "Nom affiché"], ["display_name", "Nom affiché"],
    ["accent_color", "Couleur"], ["legacy_username", "Ancien pseudo"], ["locale", "Langue"], ["bio", "Biographie"], ["pronouns", "Pronoms"], ["tag", "Tag de serveur"]
]);

function guildImage(item: RecordData) {
    const guild = object(item.guild) ? item.guild : item;
    const src = mediaLink(item.guild_icon_url ?? guild.icon_url);
    if (!src) return;
    const url = new URL(src);
    if (!url.pathname.startsWith("/icons/")) return;
    url.searchParams.set("size", "64");
    return url.href;
}

function eventLabel(item: RecordData) {
    const kinds = ["join", "boost", "boost_tier1", "boost_tier2", "boost_tier3"];
    const kind = kinds.includes(text(item.kind)) ? text(item.kind) : kinds[Number(item.type) - 7];
    if (!kind) return "";
    if (kind === "join") return "A rejoint le serveur";
    return kind === "boost" ? "A boosté le serveur" : `A boosté le serveur (niveau ${kind.slice(-1)} atteint)`;
}

function histories(data: RecordData, id: string): Row[] {
    const names = records(data.names).flatMap(item => {
        const period = { date: text(item.first_seen), end: text(item.last_seen), group: "Historique des pseudos" };
        return [
            { ...period, title: "Nom affiché", detail: text(item.global_name) },
            { ...period, title: "Pseudo Discord", detail: text(item.username) }
        ].filter(row => row.detail);
    });
    const avatars = records(data.avatar_history).map((item, index) => {
        const hash = text(item.avatar);
        const image = item.local_url && /^(a_)?[0-9a-f]{32}$/i.test(hash)
            ? `https://brixhub.ru/api/dossier/avatar/${id}/${hash}` : mediaLink(item.cdn_url);
        return { group: "Historique des avatars", title: `Avatar ${index + 1}`, detail: "", image: mediaLink(item.cdn_url), archive: image?.startsWith("https://brixhub.ru/") ? image : undefined,
            date: text(item.first_seen), end: text(item.last_seen) };
    });
    return [...names, ...avatars];
}

function profileRows(value: unknown, timeline = false): Row[] {
    return records(value).flatMap(item => {
        const title = identityLabels.get(text(item.kind));
        const detail = text(item.value).trim();
        if (!title || !detail) return [];
        return [{ group: timeline ? "Chronologie des changements" : "Profil", title, detail,
            date: text(timeline ? item.at : item.first_seen), end: timeline ? "" : text(item.last_seen) }];
    });
}

function sourceChannel(item: RecordData) {
    const guild = object(item.guild) ? item.guild : {};
    const channel = object(item.channel) ? item.channel : {};
    return { guildId: text(item.guild_id ?? guild.id ?? guild.guild_id), channelId: text(item.channel_id ?? channel.id ?? channel.channel_id) };
}

function rows(section: Section, data: RecordData): Row[] {
    switch (section) {
        case "Messages":
        case "Mentions":
            return records(data.messages).map(item => ({
                markdown: true, author: section === "Mentions" ? mentionAuthor(item) : undefined,
                guildName: text(object(item.guild) ? item.guild.name : item.guild_name ?? item.guild),
                channelName: text(item.channel_name), ...sourceChannel(item), messageId: text(item.message_id ?? item.id), previews: messagePreviews(item), image: guildImage(item), title: location(item), date: text(item.timestamp),
                detail: [eventLabel(item), text(item.content), ...records(item.attachments).map(file => text(file.filename))].filter(Boolean).join("\n") || "Message sans texte"
            }));
        case "Streams":
        case "Vocal": {
            const sessions = section === "Vocal" ? data.recent_sessions : data.sessions ?? data.recent_sessions ?? data.streams;
            return records(sessions).map(item => {
                const date = text(section === "Vocal" ? item.joined_at ?? item.started_at : item.started_at ?? item.joined_at);
                const start = Date.parse(date);
                const finish = text(item.left_at ?? item.ended_at);
                const seconds = typeof item.duration_seconds === "number" ? item.duration_seconds : (Date.parse(finish) - start) / 1000;
                const known = Number.isFinite(seconds) && seconds >= 0;
                const ongoing = item.ongoing === true;
                return {
                    ...sourceChannel(item), image: guildImage(item), title: location(item) || section, date, detail: "",
                    session: { channel: text(item.channel_name) || (object(item.channel) ? text(item.channel.name) : ""),
                        guild: text(object(item.guild) ? item.guild.name : item.guild_name ?? item.guild), stream: section === "Streams", minutes: known ? Math.round(seconds / 60) : undefined, ongoing,
                        finish: finish || (!ongoing && known && Number.isFinite(start) ? new Date(start + seconds * 1000).toISOString() : "") }
                };
            });
        }
        case "Médias":
            return records(data.media).map(item => ({
                ...sourceChannel(item), messageId: text(item.message_id), image: guildImage(item), title: text(item.filename) || "Fichier", detail: [text(item.content_type ?? item.kind), location(item)].filter(Boolean).join(" · "),
                date: text(item.timestamp), link: mediaLink(item.url), previews: preview(item.url, item.content_type ?? item.kind, item.filename, item)
            }));
        case "Identité":
            return [
                ...profileRows(data.global),
                ...profileRows(data.timeline, true),
                ...records(data.guilds).map(item => ({
                    group: "Serveurs", image: guildImage(item), title: text(item.name) || "Serveur",
                    detail: [text(item.bio), text(item.pronouns),
                        ...records(item.nicks).map(n => text(n.value)).filter(Boolean).map(n => "Pseudo · " + n),
                        ...records(item.roles).map(r => text(r.name)).filter(Boolean).map(r => "Rôle · " + r)
                    ].filter(Boolean).join("\n"),
                    date: text(item.joined_at)
                }))
            ];
    }
}

export async function lookup(_: IpcMainInvokeEvent, id: string, section: Section = "Messages") {
    if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) throw new Error("Identifiant Discord invalide.");
    const routes: Record<Section, string> = {
        Messages: id + "?messages=60", Mentions: "mentions/" + id + "?limit=60",
        Vocal: id + "/voice?sessions=60&days=30", Médias: id + "/media?limit=60",
        Streams: id + "/streams?limit=60", Identité: id + "/identity"
    };
    if (!Object.hasOwn(routes, section)) throw new Error("Rubrique inconnue.");
    if (section === "Identité") {
        const [profile, dossier] = await Promise.all([read(routes[section]), read(id + "?messages=1")]);
        return { rows: [...histories(dossier, id), ...rows(section, profile)], servers: [] };
    }
    const data = await read(routes[section]);
    const servers = section === "Messages" && Array.isArray(data.servers) ? data.servers.filter(object)
        .map(s => ({ id: text(s.guild_id), name: text(s.name), count: Number(s.message_count), image: guildImage(s) }))
        .filter(s => s.name && Number.isFinite(s.count) && s.count > 0)
        .sort((a, b) => b.count - a.count).slice(0, 10) : [];
    return { rows: rows(section, data), servers };
}

export async function guildProfile(_: IpcMainInvokeEvent, id: string) {
    if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) throw new Error("Serveur inconnu.");
    const data = await readAPI("guild/" + id + "/profile");
    const guild = object(data.guild) ? data.guild : object(data.profile) ? data.profile : data;
    function count(value: unknown) {
        return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    }
    const code = text(guild.vanity_url_code);
    return {
        name: text(guild.name), icon: mediaLink(guild.icon_url), banner: mediaLink(guild.banner_url),
        description: text(guild.description), verified: Array.isArray(guild.features) && guild.features.includes("VERIFIED"),
        online: count(guild.approximate_presence_count ?? guild.presence_count ?? guild.online_count),
        members: count(guild.approximate_member_count ?? guild.member_count),
        invite: /^[a-z\d-]{2,32}$/i.test(code) ? code : undefined
    };
}

function read(path: string) {
    return readAPI("dossier/" + path);
}

async function readAPI(path: string): Promise<RecordData> {
    const response = await fetch("https://brixhub.ru/api/" + path, {
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(12000)
    });
    if (response.status === 404) return {};
    if (!response.ok) throw new Error(`Le service a répondu HTTP ${response.status}.`);
    const data: unknown = await response.json();
    if (!object(data)) throw new Error("Format de fiche inattendu.");
    return data;
}

export async function avatar(_: IpcMainInvokeEvent, path: string) {
    if (typeof path !== "string" || !/^https:\/\/brixhub\.ru\/api\/dossier\/avatar\/\d{17,20}\/(?:a_)?[0-9a-f]{32}$/i.test(path)) throw new Error("Avatar invalide.");
    const response = await fetch(path, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000) });
    return imageData(response);
}

async function imageData(response: Response) {
    const mime = response.headers.get("content-type")?.split(";")[0];
    if (!response.ok || !mime || !/^image\/(png|jpeg|webp|gif|avif)$/.test(mime) || !response.body) throw new Error("Avatar indisponible.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 8 * 1024 * 1024) {
            await reader.cancel();
            throw new Error("Avatar trop volumineux.");
        }
        chunks.push(value);
    }
    return `data:${mime};base64,${Buffer.concat(chunks).toString("base64")}`;
}

export async function klipyGif(_: IpcMainInvokeEvent, slug: string) {
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,180}$/i.test(slug)) throw new Error("Lien Klipy invalide.");
    const options = { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(12000) } as const;
    const key = process.env.KLIPY_APP_KEY;
    let src: string | undefined;
    if (key) {
        const res = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(key)}/gifs/items?slugs=${slug}`, options);
        if (res.ok) {
            const item = (await res.json()).data?.data?.[0];
            src = item?.file?.sm?.gif?.url ?? item?.file?.md?.gif?.url;
        }
    } else {
        const page = await fetch("https://klipy.com/gifs/" + slug, options);
        if (page.ok) {
            const tags = (await page.text()).match(/<meta\b[^>]+>/gi) ?? [];
            const image = tags.find(tag => /property=["']og:image["']/i.test(tag) && /\.gif\b/i.test(tag));
            src = image?.match(/content=["']([^"']+)["']/i)?.[1].replaceAll("&amp;", "&");
        }
    }
    if (!src || !/^https:\/\/static[12]?\.klipy\.com\//i.test(src)) throw new Error("GIF Klipy indisponible.");
    return imageData(await fetch(src, options));
}
