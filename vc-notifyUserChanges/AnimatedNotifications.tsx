/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./animatedNotifications.css";

import { useSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { createRoot, React, useEffect, useLayoutEffect, useRef, useState, useStateFromStores, WindowStore } from "@webpack/common";
import type { ReactNode } from "react";

interface Card {
    source: "user-changes" | "relationship";
    title: string;
    body: ReactNode;
    icon?: string;
    at?: number;
    detail?: ReactNode;
    timeout?: number;
    permanent?: boolean;
    onClick?(): void;
    onClose?(): void;
}

type Entry = Card & { id: number; at: number; };
const entranceInterval = 70;
const exitDuration = 160;
const easing = "cubic-bezier(0.23, 1, 0.32, 1)";
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
let root: ReturnType<typeof createRoot> | undefined;
let lastId = 0;
let revealTimer: ReturnType<typeof setTimeout> | undefined;
let pending: Entry[] = [];
let visible: Entry[] = [];
const visibilityListeners = new Set<() => void>();

function subscribeToVisibility(listener: () => void) {
    visibilityListeners.add(listener);
    return () => { visibilityListeners.delete(listener); };
}

export function useHasVisibleAnimatedNotifications(source: Card["source"]) {
    return React.useSyncExternalStore(subscribeToVisibility, () => visible.some(entry => entry.source === source));
}

function setVisible(entries: Entry[]) {
    visible = entries;
    render();
    visibilityListeners.forEach(listener => listener());
}

function remove(entry: Entry) {
    setVisible(visible.filter(item => item.id !== entry.id));
    entry.onClose?.();
}

const NotificationCard = ErrorBoundary.wrap(function NotificationCard({ entry, timeout, focused }: {
    entry: Entry;
    timeout: number;
    focused: boolean;
}) {
    const [closing, setClosing] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [focusWithin, setFocusWithin] = useState(false);
    const clicked = useRef(false);

    useEffect(() => {
        if (closing) {
            const timer = setTimeout(() => remove(entry), exitDuration);
            return () => clearTimeout(timer);
        }
        if (!timeout || entry.permanent || !focused || hovered || focusWithin) return;
        const timer = setTimeout(() => setClosing(true), timeout);
        return () => clearTimeout(timer);
    }, [entry, timeout, focused, hovered, focusWithin, closing]);

    function activate() {
        if (clicked.current || closing) return;
        clicked.current = true;
        setClosing(true);
        entry.onClick?.();
    }

    const relationship = entry.source === "relationship";
    const actionLabel = entry.onClick
        ? relationship ? "Open user profile" : "Ouvrir l’historique"
        : "Dismiss notification";
    const timestamp = new Date(entry.at);
    const content = <>
        <span className="vc-animated-notification-icon" aria-hidden="true">
            {entry.icon
                ? <img src={entry.icon} alt="" />
                : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d={relationship
                        ? "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m16-11h4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"
                        : "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"} />
                </svg>}
        </span>
        <span className="vc-animated-notification-copy">
            <span className="vc-animated-notification-heading">
                <strong>{entry.title}</strong>
                <time dateTime={timestamp.toISOString()} title={timestamp.toLocaleString()}>{timeFormat.format(timestamp)}</time>
            </span>
            <span className="vc-animated-notification-description">{entry.body}</span>
            {entry.detail && <span className="vc-animated-notification-detail">{entry.detail}</span>}
        </span>
    </>;

    return (
        <div className="vc-animated-notification-row" data-id={entry.id}>
            <div
                className="vc-animated-notification-card"
                data-source={entry.source}
                data-closing={closing}
                inert={closing}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onFocus={() => setFocusWithin(true)}
                onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
                }}
                onContextMenu={event => {
                    event.preventDefault();
                    setClosing(true);
                }}
            >
                {entry.onClick || relationship
                    ? <button type="button" className="vc-animated-notification-body" onClick={activate} title={actionLabel}>{content}</button>
                    : <div className="vc-animated-notification-body">{content}</div>}
                <button type="button" className="vc-animated-notification-close" aria-label={relationship ? "Dismiss notification" : "Fermer la notification"} onClick={() => setClosing(true)}>
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                        <path d="m4 4 8 8m0-8-8 8" />
                    </svg>
                </button>
            </div>
        </div>
    );
}, { onError: ({ props }) => setTimeout(() => remove(props.entry), 0) });

const NotificationStack = ErrorBoundary.wrap(function NotificationStack({ entries }: { entries: Entry[]; }) {
    const { timeout, position } = useSettings(["notifications.timeout", "notifications.position"]).notifications;
    const focused = useStateFromStores([WindowStore], () => WindowStore.isFocused());
    const container = useRef<HTMLDivElement>(null);
    const previousPositions = useRef(new Map<Element, number>());

    useLayoutEffect(() => {
        const stack = container.current!;
        const stackTop = stack.getBoundingClientRect().top;
        const positions = new Map<Element, number>();
        const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

        for (const row of Array.from(stack.children) as HTMLElement[]) {
            const top = stackTop + row.offsetTop;
            const previousTop = previousPositions.current.get(row);
            positions.set(row, top);
            if (previousTop == null || previousTop === top) continue;

            const { transform } = getComputedStyle(row);
            const offset = transform === "none" ? 0 : new DOMMatrix(transform).m42;
            row.getAnimations().forEach(animation => animation.cancel());
            if (!reduceMotion) {
                row.animate([
                    { transform: `translateY(${previousTop - top + offset}px)` },
                    { transform: "translateY(0)" },
                ], { duration: 220, easing });
            }
        }
        previousPositions.current = positions;
    }, [entries, position]);

    return (
        <div ref={container} className="vc-animated-notification-stack" data-position={position} aria-live="polite" aria-relevant="additions">
            {entries.map(entry => <NotificationCard key={entry.id} entry={entry} timeout={entry.timeout ?? timeout} focused={focused} />)}
        </div>
    );
}, { noop: true });

function render() {
    root?.render(<NotificationStack entries={visible} />);
}

function reveal() {
    const entry = pending.shift();
    if (!entry) return;
    setVisible([entry, ...visible]);
    revealTimer = setTimeout(() => {
        revealTimer = undefined;
        reveal();
    }, entranceInterval);
}

export function showAnimatedNotification(card: Card) {
    if (!root) {
        const host = document.createElement("div");
        document.body.append(host);
        root = createRoot(host);
        render();
    }
    pending.push({ ...card, id: ++lastId, at: card.at ?? Date.now() });
    if (revealTimer === undefined) reveal();
}

export function clearAnimatedNotifications(source: Card["source"]) {
    pending = pending.filter(entry => entry.source !== source);
    if (!pending.length) {
        clearTimeout(revealTimer);
        revealTimer = undefined;
    }
    setVisible(visible.filter(entry => entry.source !== source));
}
