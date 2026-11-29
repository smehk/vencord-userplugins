/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useState } from "@webpack/common";
import type { KeyboardEvent, PointerEvent } from "react";

type HSV = [hue: number, saturation: number, value: number];

const unit = (n: number) => Math.max(0, Math.min(1, n));
export const hexColor = /^#[0-9a-f]{6}$/i;

function toHSV(hex: string): HSV {
    const [r, g, b] = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const v = Math.max(r, g, b);
    const d = v - Math.min(r, g, b);
    if (d === 0) return [0, 0, v];
    const sector = v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
    return [(sector * 60 + 360) % 360, d / v, v];
}

function toHex([h, s, v]: HSV) {
    const channel = (n: number) => {
        const k = (n + h / 60) % 6;
        return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
            .toString(16).padStart(2, "0");
    };
    return "#" + channel(5) + channel(3) + channel(1);
}

// Kibo UI's saturation plane and hue control, adapted to Vencord without Tailwind or Radix.
export function ColorPicker({ initial, onChange }: { initial: string; onChange: (color: string) => void; }) {
    const [[h, s, v], setHSV] = useState(() => toHSV(initial));
    const [hex, setHex] = useState(initial);

    function update(next: HSV) {
        const color = toHex(next);
        setHSV(next);
        setHex(color);
        onChange(color);
    }

    function pick(event: PointerEvent<HTMLDivElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        update([h, unit((event.clientX - rect.left) / rect.width), 1 - unit((event.clientY - rect.top) / rect.height)]);
    }

    function move(event: KeyboardEvent<HTMLDivElement>) {
        const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
        const dy = Number(event.key === "ArrowUp") - Number(event.key === "ArrowDown");
        if (!dx && !dy) return;
        event.preventDefault();
        const step = event.shiftKey ? 0.1 : 0.02;
        update([h, unit(s + dx * step), unit(v + dy * step)]);
    }

    return <div className="vc-speaking-colors-picker">
        <div
            className="vc-speaking-colors-plane"
            role="group"
            aria-label="Saturation et luminosité, à régler avec les flèches"
            tabIndex={0}
            style={{ background: "linear-gradient(transparent, black), linear-gradient(90deg, white, transparent), hsl(" + h + ", 100%, 50%)" }}
            onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId);
                pick(event);
            }}
            onPointerMove={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event);
            }}
            onKeyDown={move}
        >
            <span className="vc-speaking-colors-thumb" style={{ left: s * 100 + "%", top: (1 - v) * 100 + "%" }} />
        </div>
        <input
            className="vc-speaking-colors-hue"
            type="range"
            aria-label="Teinte"
            min={0}
            max={359}
            value={h}
            style={{ color: "hsl(" + h + ", 100%, 50%)" }}
            onChange={event => update([event.currentTarget.valueAsNumber, s, v])}
        />
        <label className="vc-speaking-colors-row">
            <span className="vc-speaking-colors-swatch" style={{ color: toHex([h, s, v]) }} />
            HEX
            <input
                value={hex}
                maxLength={7}
                onChange={event => {
                    const { value } = event.currentTarget;
                    setHex(value);
                    if (hexColor.test(value)) {
                        setHSV(toHSV(value));
                        onChange(value.toLowerCase());
                    }
                }}
            />
        </label>
    </div>;
}
