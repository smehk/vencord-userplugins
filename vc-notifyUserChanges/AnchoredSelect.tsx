/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./AnchoredSelect.css";

import ErrorBoundary from "@components/ErrorBoundary";
import { React } from "@webpack/common";

interface SelectProps {
    options: { value: string; label: string; }[];
    select(value: string): void;
    isSelected(value: string): boolean;
    placeholder: string;
    serialize(value: string): string;
    closeOnSelect: boolean;
}

export const AnchoredSelect = ErrorBoundary.wrap((props: SelectProps) => {
    const root = React.useRef<HTMLDivElement>(null);
    const [open, setOpen] = React.useState(false);
    const [active, setActive] = React.useState(0);
    const id = React.useId();
    const selected = props.options.findIndex(option => props.isSelected(option.value));

    React.useEffect(() => {
        if (!open) return;
        const closeOutside = (event: PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", closeOutside, true);
        return () => document.removeEventListener("pointerdown", closeOutside, true);
    }, [open]);

    React.useLayoutEffect(() => {
        if (!open) return;
        const item = root.current?.querySelector<HTMLElement>(`[data-option-index="${active}"]`);
        const list = item?.parentElement;
        if (!item || !list) return;
        if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
        else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
            list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    }, [open, active]);

    const choose = (index: number) => {
        const option = props.options[index];
        if (option) props.select(option.value);
        setOpen(false);
    };

    return <div ref={root} className="vc-notify-local-select" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
        <button type="button" className="vc-notify-local-select-trigger"
            role="combobox" aria-label={props.placeholder} aria-haspopup="listbox"
            aria-expanded={open} aria-controls={open ? id : undefined}
            aria-activedescendant={open ? `${id}-${active}` : undefined}
            onClick={() => { setActive(Math.max(0, selected)); setOpen(!open); }}
            onKeyDown={event => {
                if (event.key === "Escape" && open) {
                    event.preventDefault(); event.stopPropagation(); setOpen(false);
                } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                    event.preventDefault(); event.stopPropagation();
                    setOpen(true);
                    const current = open ? active : Math.max(0, selected);
                    setActive(event.key === "Home" ? 0 : event.key === "End" ? props.options.length - 1
                        : Math.max(0, Math.min(props.options.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
                } else if (open && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault(); event.stopPropagation(); choose(active);
                } else if (event.key === "Tab") setOpen(false);
            }}>
            <span>{props.options[selected]?.label ?? props.placeholder}</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}>
                <path d="m5 9 7 7 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </button>
        {open && <div id={id} role="listbox" aria-label={props.placeholder} className="vc-notify-local-select-list">
            {props.options.map((option, index) => <div key={option.value} id={`${id}-${index}`}
                role="option" aria-selected={props.isSelected(option.value)} data-option-index={index}
                className={`vc-notify-local-select-option${index === active ? " vc-notify-local-select-active" : ""}`}
                onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>
                <span>{option.label}</span>
                {props.isSelected(option.value) && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="m5 12 4 4L19 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>}
            </div>)}
        </div>}
    </div>;
}, { noop: true });
