/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { openImageModal, openInviteModal } from "@utils/discord";
import definePlugin, { PluginNative } from "@utils/types";
import type { MessageAttachment, RenderModalProps, User } from "@vencord/discord-types";
import { findByCodeLazy, findComponentByCodeLazy } from "@webpack";
import { ChannelRouter, ChannelStore, Constants, GuildMemberCountStore, GuildStore, Menu, Modal, NavigationRouter, openMediaModal, openModal, Parser, PermissionsBits, PermissionStore, Popout, React, RestAPI, SelectedChannelStore, UserStore, UserUtils } from "@webpack/common";

migratePluginSettings("UserLookup", "BrixLookup");
const NativeMention = findComponentByCodeLazy(".USER_MENTION)");
const Native = VencordNative.pluginHelpers.UserLookup as PluginNative<typeof import("./native")>;
const sections = ["Messages", "Mentions", "Vocal", "Médias", "Streams", "Identité"] as const;
type Section = typeof sections[number];
type Payload = Awaited<ReturnType<typeof Native.lookup>>;
type Result = Payload["rows"];

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function ViewableImage({ src, original = src, name, size, onError }: {
    src: string; original?: string; name: string; size?: number; onError?: () => void;
}) {
    const ref = React.useRef<HTMLImageElement>(null);
    function view() {
        const img = ref.current;
        if (!img?.naturalWidth) return;
        const open = (url: string, width: number, height: number) => openImageModal({ url, original: url, width, height, alt: name });
        if (original === src) return open(src, img.naturalWidth, img.naturalHeight);
        const full = new Image();
        full.onload = () => open(original, full.naturalWidth, full.naturalHeight);
        full.onerror = () => open(src, img.naturalWidth, img.naturalHeight);
        full.src = original;
    }
    return <button className={size ? "vc-brix-photo" : "vc-lookup-image"} aria-label={`Agrandir · ${name}`} onClick={view}>
        <img ref={ref} className={size ? undefined : "vc-brix-media"} src={src} alt={name} width={size} height={size}
            loading="lazy" decoding="async" onError={onError} />
    </button>;
}

function Photo({ src, name, size }: { src: string; name: string; size: number; }) {
    const [failed, fail] = React.useState(false);
    if (failed) return null;
    const full = new URL(src, window.location.origin);
    if (full.protocol === "https:") full.searchParams.set("size", "1024");
    return <ViewableImage src={src} original={full.href} name={name} size={size} onError={() => fail(true)} />;
}

const loadingAuthors = new Map<string, Promise<User | undefined>>();
function resolveAuthor(id: string) {
    let request = loadingAuthors.get(id);
    if (!request) {
        request = Promise.resolve().then(() => UserStore.getUser(id) || UserUtils.getUser(id))
            .finally(() => loadingAuthors.delete(id)) as Promise<User | undefined>;
        loadingAuthors.set(id, request);
    }
    return request;
}

function AuthorAvatar({ author }: { author: NonNullable<Result[number]["author"]>; }) {
    const anchor = React.useRef<HTMLSpanElement>(null);
    const [src, setSrc] = React.useState(() => author.avatar || UserStore.getUser(author.id)?.getAvatarURL(null, 64, false) || "");
    const [unavailable, setUnavailable] = React.useState(false);
    React.useEffect(() => {
        if (src || unavailable || !author.id) return;
        let active = true;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            resolveAuthor(author.id).then(user => {
                if (!active) return;
                if (user) setSrc(user.getAvatarURL(null, 64, false));
                else setUnavailable(true);
            }, () => { if (active) setUnavailable(true); });
        });
        observer.observe(anchor.current!);
        return () => { active = false; observer.disconnect(); };
    }, [author.id, src, unavailable]);
    const full = src && new URL(src, window.location.origin);
    if (full) full.searchParams.set("size", "1024");
    return <span ref={anchor} className="vc-lookup-author-avatar">
        {src && full ? <ViewableImage src={src} original={full.href} name={author.name || "Auteur"} size={24} onError={() => {
            if (src !== author.avatar || unavailable) setUnavailable(true);
            else if (UserStore.getUser(author.id)?.getAvatarURL(null, 64, false) === src) setUnavailable(true);
            setSrc("");
        }} /> : (author.name || "?").slice(0, 1)}
    </span>;
}

function formatDate(value: string) {
    const date = Date.parse(value);
    return Number.isFinite(date) ? `${dateFormat.format(date)} - ${timeFormat.format(date)}` : "";
}

function Mention({ id, channelId, label }: { id: string; channelId?: string; label?: string; }) {
    const [user, setUser] = React.useState<User | undefined>(() => UserStore.getUser(id));
    const [failed, setFailed] = React.useState(false);
    const anchor = React.useRef<HTMLSpanElement>(null);
    const requested = React.useRef(false);
    const pending = React.useRef(false);
    React.useEffect(() => {
        if (requested.current && user) {
            requested.current = false;
            anchor.current?.querySelector<HTMLElement>(".mention")?.click();
        }
    }, [user]);
    async function resolve() {
        if (pending.current) return;
        pending.current = true;
        try {
            const value = await UserUtils.getUser(id);
            setUser(value);
            setFailed(!value);
        } catch { setFailed(true); }
        finally { pending.current = false; }
    }
    return <span ref={anchor}>{user
        ? <NativeMention className="mention" userId={id} channelId={channelId || SelectedChannelStore.getChannelId()} />
        : <button className="vc-brix-mention" onMouseEnter={resolve} onClick={() => { requested.current = true; void resolve(); }}>
            {failed ? "Profil indisponible" : "@" + (label || id)}
        </button>}</span>;
}

let parseMessage: ReturnType<typeof Parser.reactParserFor>;
function MessageBody({ value, channelId }: { value: string; channelId?: string; }) {
    parseMessage ??= Parser.reactParserFor({
        ...Parser.defaultRules,
        brixMention: {
            order: 0,
            match: (source: string) => /^<@!?(\d{17,20})>/.exec(source),
            parse: (match: RegExpExecArray) => ({ id: match[1] }),
            react: ({ id }: { id: string; }, _: unknown, state: { key: string; channelId?: string; }) =>
                <Mention key={state.key} id={id} channelId={state.channelId} />
        }
    });
    return <div className="vc-brix-message">{parseMessage(value, true, { allowLinks: true, channelId })}</div>;
}

function ArchivedPhoto({ row }: { row: Result[number]; }) {
    const ref = React.useRef<HTMLSpanElement>(null);
    const [src, setSrc] = React.useState("");
    React.useEffect(() => {
        let active = true;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(e => e.isIntersecting)) return;
            observer.disconnect();
            if (row.archive) Native.avatar(row.archive).then(url => { if (active) setSrc(url); })
                .catch(() => { if (active) setSrc(row.image || "missing"); });
            else setSrc(row.image || "missing");
        });
        observer.observe(ref.current!);
        return () => { active = false; observer.disconnect(); };
    }, [row]);
    return <span ref={ref} className="vc-brix-avatar">{src === "missing" ? "Image indisponible" : src && <Photo src={src} name={row.title} size={80} />}</span>;
}

const pendingGifs = new Map<string, Promise<string>>();
function KlipyGif({ slug }: { slug: string; }) {
    const [src, setSrc] = React.useState("");
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        let active = true;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            let request = pendingGifs.get(slug);
            if (!request) {
                request = Native.klipyGif(slug).finally(() => pendingGifs.delete(slug));
                pendingGifs.set(slug, request);
            }
            request.then(value => { if (active) setSrc(value); }, () => { if (active) setSrc("missing"); });
        });
        observer.observe(ref.current!);
        return () => { active = false; observer.disconnect(); };
    }, [slug]);
    return <div ref={ref}>{src === "missing" ? "GIF indisponible" : src ? <ViewableImage src={src} name="GIF" /> : "Chargement du GIF…"}</div>;
}

function setInitialVideoVolume(video: HTMLVideoElement | null) {
    if (video) video.volume = 0.25;
}

function InlineMedia({ media, title, row }: { row: Result[number]; media: NonNullable<Result[number]["previews"]>[number]; title: string; }) {
    const [failed, fail] = React.useState(false);
    if (media.kind === "klipy") return <KlipyGif slug={media.url} />;
    if (failed) return <small>Aperçu indisponible ou format non pris en charge.</small>;
    if (media.kind === "audio") return <audio className="vc-lookup-audio" aria-label="Écouter le fichier audio" src={media.url} controls preload="none" onError={() => fail(true)} />;
    if (media.kind === "image") return <ViewableImage src={media.url} name={title} onError={() => fail(true)} />;
    if (media.kind === "video") return <ErrorBoundary fallback={() => <small>Lecteur Discord indisponible.</small>}>
        <AttachmentVideo media={media} row={row} />
    </ErrorBoundary>;
    const loop = media.kind === "gifvideo";
    return <video ref={setInitialVideoVolume} className="vc-brix-media" src={media.url} preload="none" controls playsInline loop={loop} muted={loop} autoPlay={loop} onError={() => fail(true)} />;
}

function destination(row: Result[number], channelOnly = false) {
    if (!row.channelId || !/^\d{17,20}$/.test(row.channelId)) return;
    const channel = ChannelStore.getChannel(row.channelId);
    if (!channel?.guild_id || !GuildStore.getGuild(channel.guild_id) || (row.guildId && channel.guild_id !== row.guildId)) return;
    if (!PermissionStore.can(PermissionsBits.VIEW_CHANNEL, channel)) return;
    if (row.session) return channel.isVocal() ? channel : undefined;
    if (channelOnly) return channel;
    if (row.messageId && /^\d{17,20}$/.test(row.messageId) && PermissionStore.can(PermissionsBits.READ_MESSAGE_HISTORY, channel)) return channel;
}

function Session({ row }: { row: Result[number]; }) {
    const session = row.session!;
    const start = Date.parse(row.date);
    const end = Date.parse(session.finish);
    const crossesDay = Number.isFinite(start) && Number.isFinite(end) && dateFormat.format(start) !== dateFormat.format(end);
    return <p className="vc-brix-session"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {session.stream ? <><rect x="2" y="3" width="20" height="14" rx="3" /><path d="M10 17h4v3h3v1H7v-1h3z"/>
            <path d="m13 5 5 4-5 4v-3c-3 0-5 1-7 3 1-4 3-6 7-6z" fill="var(--background-base-low, #303038)" /></> : <><path d="M3 9h4l5-5v16l-5-5H3z"/><path d="M15 8a5 5 0 0 1 0 8m2-11a8 8 0 0 1 0 14" fill="none" stroke="currentColor" strokeWidth="2"/></>}
    </svg>{session.minutes !== undefined && <strong>{session.minutes} min</strong>}
        {Number.isFinite(start) && (Number.isFinite(end) ? `de ${timeFormat.format(start)} à ${timeFormat.format(end)}${crossesDay ? " (" + dateFormat.format(end) + ")" : ""}` : `depuis ${timeFormat.format(start)}`)}
        {session.ongoing ? " · En cours" : !Number.isFinite(end) ? " · Fin inconnue" : ""}
    </p>;
}

function renderRow(row: Result[number], index: number, close: () => void) {
    const channel = destination(row, true);
    function openChannel() {
        const target = destination(row, true);
        if (target) {
            close();
            ChannelRouter.transitionToChannel(target.id);
        }
    }
    const jump = destination(row) ? () => {
        const channel = destination(row);
        if (!channel) return;
        close();
        if (row.session) ChannelRouter.transitionToChannel(channel.id);
        else NavigationRouter.transitionTo(`/channels/${channel.guild_id}/${channel.id}/${row.messageId}`);
    } : undefined;
    const period = [formatDate(row.date), formatDate(row.end || "")].filter(Boolean).join(" → ");
                    return <article key={index}>
                        <header>
                            {row.group === "Historique des avatars" ? <ArchivedPhoto row={row} /> : row.image && <Photo key={row.image} src={row.image} name={row.title} size={32} />}
                            <strong>{(row.markdown || row.session) && channel ? <>
                                {(row.session?.guild || row.guildName) && (row.session?.guild || row.guildName) + " · "}
                                <button className="vc-lookup-channel" onClick={openChannel} title="Ouvrir le salon">
                                    {row.session?.channel || row.channelName || channel.name}
                                </button>
                            </> : row.title}</strong>
                            {period && <time>{period}</time>}
                        </header>
                        {row.author && <div className="vc-lookup-author">
                            <AuthorAvatar key={row.author.id + (row.author.avatar || "")} author={row.author} />
                            <span className="vc-lookup-title-mention">{row.author.id ? <Mention id={row.author.id} channelId={row.channelId} label={row.author.name} /> : row.author.name}</span>
                        </div>}
                        {row.session && <Session row={row} />}
                        {row.markdown ? <MessageBody value={row.detail} channelId={row.channelId} /> : row.detail && <p>{row.detail}</p>}
                        {row.previews?.map(media => <InlineMedia key={media.url} media={media} title={row.title} row={row} />)}
                        {!row.previews?.length && row.link && <a href={row.link} target="_blank" rel="noreferrer">Ouvrir le média</a>}
                        {jump && !row.session && <button className="vc-lookup-context" onClick={jump}>Contexte</button>}
                    </article>;
}

type RankedGuild = Payload["servers"][number];

const ChannelMessage = findComponentByCodeLazy("childrenExecutedCommand:", ".hideAccessories");
const buildLocalMessage = findByCodeLazy('username:"Clyde"');
const toMessageRecord = findByCodeLazy(".createFromServer(", ".isBlockedForMessage", "messageReference:");

function AttachmentVideo({ media, row }: { media: NonNullable<Result[number]["previews"]>[number]; row: Result[number]; }) {
    const { channelId } = row;
    const channel = ChannelStore.getChannel(channelId || "") || ChannelStore.getChannel(SelectedChannelStore.getChannelId());
    const [fresh, setFresh] = React.useState<MessageAttachment>();
    const [status, setStatus] = React.useState("");
    const [broken, setBroken] = React.useState(false);
    const attempted = React.useRef(false);
    const url = fresh?.url || media.url;
    const proxy = new URL(url);
    if (proxy.hostname === "cdn.discordapp.com") proxy.hostname = "media.discordapp.net";
    const attachmentId = proxy.pathname.match(/\/attachments\/\d+\/(\d+)\//)?.[1];

    async function recover() {
        if (attempted.current) return;
        attempted.current = true;
        if (!destination(row) || !attachmentId || !channelId || !row.messageId) {
            setBroken(true);
            return;
        }
        try {
            setStatus("Actualisation du fichier…");
            const { body } = await RestAPI.get({
                url: Constants.Endpoints.MESSAGES(channelId), query: { around: row.messageId, limit: 1 }
            });
            const original = Array.isArray(body) && body.find(m => m.id === row.messageId);
            const file = original?.attachments?.find((a: MessageAttachment) => a.id === attachmentId);
            if (!file?.url) throw new Error();
            setFresh(file);
            setBroken(false);
        } catch {
            setBroken(true);
        } finally { setStatus(""); }
    }
    const initialized = React.useRef(new WeakSet<HTMLVideoElement>());
    const message = React.useMemo(() => {
        if (!channel) return;
        const local = buildLocalMessage({ channelId: channel.id, content: "", embeds: [] });
        const filename = media.filename || "video.mp4";
        const contentType = media.mime || (/\.webm$/i.test(filename) ? "video/webm" : /\.mov$/i.test(filename) ? "video/quicktime" : "video/mp4");
        const attachment = {
            id: attachmentId || local.id,
            url, proxy_url: media.proxy || proxy.href, filename, content_type: contentType,
            width: media.width || 640, height: media.height || 360, size: media.size || 0
        };
        return toMessageRecord({ ...local, flags: 0, channel_id: channel.id, content: "", attachments: [fresh || attachment] });
    }, [media, channel?.id, fresh, url, proxy.href, attachmentId]);
    function initialize(event: React.SyntheticEvent) {
        const video = event.target;
        if (video instanceof HTMLVideoElement && !initialized.current.has(video)) {
            initialized.current.add(video);
            setInitialVideoVolume(video);
        }
    }
    if (!channel || !message) return <small>Ouvre la fiche depuis un salon Discord pour lire la vidéo.</small>;
    if (broken) return <div>
        <small>La miniature ou le fichier vidéo est indisponible.</small>{" "}
        <button onClick={() => openMediaModal({ items: [{ type: "VIDEO", url, original: url, width: media.width || 640, height: media.height || 360 }] })}>Ouvrir dans le lecteur Discord</button>
    </div>;
    return <div className="vc-lookup-native-video" onLoadedMetadataCapture={initialize} onPlayCapture={initialize}
        onErrorCapture={event => {
            if (!(event.target instanceof HTMLImageElement || event.target instanceof HTMLVideoElement)) return;
            if (fresh) setBroken(true);
            else void recover();
        }}>
        {status && <small role="status">{status}</small>}
        <ChannelMessage id={`lookup-video-${message.id}`} channel={channel} message={message}
            subscribeToComponentDispatch={false} compact={false} />
    </div>;
}

function InviteAction({ code }: { code: string; }) {
    const [failed, setFailed] = React.useState(false);
    return <button onClick={() => openInviteModal(code).catch(() => setFailed(true))}>
        {failed ? "Invitation indisponible" : "Ouvrir l’invitation Discord"}
    </button>;
}

function InviteMessage({ code, channelId }: { code: string; channelId: string; }) {
    const message = React.useMemo(() => {
        const content = "https://discord.gg/" + code;
        const local = buildLocalMessage({ channelId, content, embeds: [] });
        return toMessageRecord({ ...local, flags: 0, content, channel_id: channelId });
    }, [code, channelId]);
    return <div className="vc-lookup-native-invite">
        <ChannelMessage id={`lookup-invite-${message.id}`} message={message} channel={ChannelStore.getChannel(channelId)}
            subscribeToComponentDispatch={false} compact={false} />
    </div>;
}

function GuildCard({ server, exit }: { server: RankedGuild; exit(): void; }) {
    const local = GuildStore.getGuild(server.id);
    const [remote, setRemote] = React.useState<Awaited<ReturnType<typeof Native.guildProfile>> | null>();
    const code = local?.vanityURLCode || remote?.invite;
    const channelId = SelectedChannelStore.getChannelId();
    React.useEffect(() => {
        if (local?.vanityURLCode) return;
        let active = true;
        Native.guildProfile(server.id).then(info => {
            if (active) setRemote(info);
        }, () => { if (active) setRemote(null); });
        return () => { active = false; };
    }, [server.id, local?.vanityURLCode]);
    React.useEffect(() => {
        if (!channelId) return;
        const onChange = () => { if (SelectedChannelStore.getChannelId() !== channelId) exit(); };
        SelectedChannelStore.addChangeListener(onChange);
        return () => SelectedChannelStore.removeChangeListener(onChange);
    }, [channelId, exit]);
    if (code && channelId && ChannelStore.getChannel(channelId)) return <ErrorBoundary fallback={() => <InviteAction code={code} />}>
        <InviteMessage code={code} channelId={channelId} />
    </ErrorBoundary>;
    const name = local?.name || remote?.name || server.name;
    const icon = remote?.icon || server.image;
    const banner = local?.banner ? `https://cdn.discordapp.com/banners/${local.id}/${local.banner}.webp?size=512` : remote?.banner;
    const description = local?.description || remote?.description;
    const online = (local && GuildMemberCountStore.getOnlineCount(server.id)) ?? remote?.online;
    const members = (local && GuildMemberCountStore.getMemberCount(server.id)) ?? remote?.members;
    return <div className="vc-lookup-guild-card" role="dialog" aria-label={name}>
        <div className="vc-lookup-guild-cover">{banner && <img src={banner} alt="" />}</div>
        <div className="vc-lookup-guild-info">
            {icon && <Photo src={icon} name={name} size={58} />}
            <strong>{name}</strong>
            {(online != null || members != null) && <small>{[online != null && online.toLocaleString("fr-FR") + " en ligne",
                members != null && members.toLocaleString("fr-FR") + " membres"].filter(Boolean).join(" · ")}</small>}
            {description && <p>{description}</p>}
            {local ? <button onClick={() => { exit(); NavigationRouter.transitionToGuild(server.id); }}>Aller sur le serveur</button>
                : code && <InviteAction code={code} />}
        </div>
    </div>;
}

function RankedServer({ server, exit }: { server: RankedGuild; exit(): void; }) {
    const anchor = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(false);
    return <Popout targetElementRef={anchor} position="bottom" shouldShow={open} onRequestClose={() => setOpen(false)}
        renderPopout={() => <GuildCard server={server} exit={exit} />}>
        {props => <button {...props} ref={anchor} type="button" className="vc-lookup-server-button" aria-expanded={open}
            title={server.name + " · " + server.count + " messages"} onClick={() => setOpen(value => !value)}>
            {server.image && <img src={server.image} alt="" width={24} height={24} />}<span>{server.name}</span>
        </button>}
    </Popout>;
}

function RankedServers({ servers, exit }: { servers: RankedGuild[]; exit(): void; }) {
    return <span className="vc-lookup-servers" aria-label="Serveurs par nombre de messages">
        {servers.slice(0, 4).map(server => <RankedServer key={server.id || server.name} server={server} exit={exit} />)}
        {servers.length > 4 && <button className="vc-lookup-server-button vc-lookup-more" onClick={() => openModal(props =>
            <Modal {...props} title={null} size="lg">
                <div className="vc-lookup-server-list" aria-label="Serveurs les plus utilisés">{servers.map(server =>
                    <RankedServer key={server.id || server.name} server={server} exit={() => { props.onClose(); exit(); }} />
                )}</div>
            </Modal>)}><span aria-hidden="true">…</span> Plus</button>}
    </span>;
}

function Profile({ user, ...props }: RenderModalProps & { user: User; }) {
    const [section, select] = React.useState<Section>("Messages");
    const cache = React.useRef(new Map<Section, Promise<Payload>>());
    const [view, setView] = React.useState<{ section: Section; rows?: Result; error?: string; }>();
    const [servers, setServers] = React.useState<Payload["servers"]>([]);
    const [retry, setRetry] = React.useState(0);
    React.useEffect(() => {
        let active = true;
        const request = cache.current.get(section) ?? Native.lookup(user.id, section);
        cache.current.set(section, request);
        request.then(({ rows, servers: ranked }) => {
            if (section === "Messages") setServers(ranked);
            if (active) setView({ section, rows });
        }, reason => {
            cache.current.delete(section);
            if (active) setView({ section, error: String(reason?.message ?? reason).split("Error: ").pop() || "Recherche impossible." });
        });
        return () => { active = false; };
    }, [section, user.id, retry]);

    const current = view?.section === section ? view : undefined;
    return <Modal {...props} title={<span className="vc-brix-heading"><Photo src={user.getAvatarURL(null, 64, false)} name={user.username} size={42} /><span className="vc-lookup-title-mention"><Mention id={user.id} /></span>
            {!!servers.length && <RankedServers servers={servers} exit={props.onClose} />}</span>}
        size="xl">
        <div className="vc-brix">
            <nav aria-label="Rubriques du profil">{sections.map(name =>
                <button key={name} aria-pressed={section === name} onClick={() => select(name)}>{name}</button>
            )}</nav>
            <section key={section} aria-label={section}>
                {current?.error && <p role="alert">{current.error} <button onClick={() => { setView(undefined); setRetry(n => n + 1); }}>Réessayer</button></p>}
                {!current && <p role="status">Chargement…</p>}
                {current?.rows?.length === 0 && <p>Aucun résultat dans cette rubrique.</p>}
                {section === "Identité" && current?.rows ? <>
                    {["Historique des pseudos", "Historique des avatars", "Profil", "Serveurs", "Chronologie des changements"].map(group => {
                        const entries = current.rows!.filter(row => row.group === group);
                        if (!entries.length) return null;
                        return <details key={group} open={group !== "Historique des avatars"}>
                            <summary>{group} ({entries.length})</summary>
                            {group === "Historique des avatars" && <a href={`https://brixhub.ru/api/dossier/${user.id}/avatars/zip`} target="_blank" rel="noreferrer">Télécharger le ZIP des avatars</a>}
                            {entries.map((row, index) => renderRow(row, index, props.onClose))}
                        </details>;
                    })}
                </> : current?.rows?.map((row, index) => renderRow(row, index, props.onClose))}
            </section>
        </div>
    </Modal>;
}

const menu: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (user?.id) children.push(<Menu.MenuItem id="brix-lookup" label="📄 Consulter la fiche"
        action={() => openModal(props => <Profile {...props} user={user} />)} />);
};

export default definePlugin({
    name: "UserLookup",
    description: "Affiche la fiche d’activité depuis le menu d’un utilisateur.",
    authors: [{ name: "0fau", id: 0n }],
    contextMenus: { "user-context": menu }
});
