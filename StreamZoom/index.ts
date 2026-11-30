/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { React, useLayoutEffect, useState } from "@webpack/common";
import type { ComponentType, Context, Key } from "react";

import { najette, ofau } from "./authors";
import { startUpdater, stopUpdater } from "./updater";

type VideoProps = Record<string, unknown>;
type VideoComponent = ComponentType<VideoProps>;

let cameraRenderer: { Video: VideoComponent; context: Context<{ enabled: boolean; }>; } | undefined;

function CameraVideo({ renderer, native, videoProps }: { renderer: NonNullable<typeof cameraRenderer>; native: VideoComponent; videoProps: VideoProps; }) {
    const { enabled } = React.useContext(renderer.context);
    return React.createElement(enabled ? renderer.Video : native, videoProps);
}

interface Point {
    x: number;
    y: number;
}

const playerFrame = '[class^="videoFrame_"], [class*=" videoFrame_"]';
const tileFrame = '[class^="tileWrapper_"], [class*=" tileWrapper_"]';

function getExpandedStage(wrapper: HTMLElement) {
    const frame = wrapper.closest<HTMLElement>(playerFrame);
    if (!frame) return null;

    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;

    // Only follow containers aligned with the focused tile. Stop before the
    // call layout widens to include a sidebar or another column of tiles.
    for (let parent = frame.parentElement; parent; parent = parent.parentElement) {
        const rect = parent.getBoundingClientRect();
        if (Math.abs(rect.left - bounds.left) > 16 || Math.abs(rect.right - bounds.right) > 16) break;
        if (rect.top < bounds.top - 24 && rect.bottom > bounds.bottom + 24) return parent;
    }
    return null;
}

function getViewport(wrapper: HTMLElement) {
    // A dedicated stream popout already gives the video wrapper the whole window.
    const frame = wrapper.closest(playerFrame);
    const bounds = wrapper.getBoundingClientRect();
    const stage = getExpandedStage(wrapper);
    const viewport = (stage ?? frame)?.getBoundingClientRect() ?? bounds;
    const tile = stage ? null : frame?.closest(tileFrame)?.getBoundingClientRect();
    const left = Math.max(viewport.left, tile?.left ?? viewport.left);
    const top = Math.max(viewport.top, tile?.top ?? viewport.top);
    const right = Math.min(viewport.right, tile?.right ?? viewport.right);
    const bottom = Math.min(viewport.bottom, tile?.bottom ?? viewport.bottom);
    const video = wrapper.querySelector("video");
    const pictureRatio = video?.videoHeight ? video.videoWidth / video.videoHeight : 0;
    const { width, height } = bounds;
    const contain = video && wrapper.ownerDocument.defaultView?.getComputedStyle(video).objectFit === "contain";
    const fitWidth = width / height <= pictureRatio;
    const hasPictureSize = contain && pictureRatio > 0 && width > 0 && height > 0;

    return {
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
        pictureWidth: Math.max(1, hasPictureSize && !fitWidth ? height * pictureRatio : width),
        pictureHeight: Math.max(1, hasPictureSize && fitWidth ? width / pictureRatio : height),
        centerX: (left + right - bounds.left - bounds.right) / 2,
        centerY: (top + bottom - bounds.top - bounds.bottom) / 2,
        clip: [top - bounds.top, bounds.right - right, bounds.bottom - bottom, left - bounds.left]
            .map(offset => offset.toFixed(2) + "px").join(" "),
    };
}

function clampAxis(value: number, center: number, pictureSize: number, viewportSize: number) {
    const radius = Math.max(0, (pictureSize - viewportSize) / 2);
    return Math.min(center + radius, Math.max(center - radius, value));
}

function clampPan(wrapper: HTMLElement, zoom: number, pan: Point, viewport = getViewport(wrapper)): Point {
    if (zoom <= 1) return { x: 0, y: 0 };
    return {
        x: clampAxis(pan.x, viewport.centerX, viewport.pictureWidth * zoom, viewport.width),
        y: clampAxis(pan.y, viewport.centerY, viewport.pictureHeight * zoom, viewport.height),
    };
}

function useViewportVersion(wrapperRef: { current: HTMLElement | null; }, zoomed: boolean) {
    const [viewportVersion, setViewportVersion] = useState("");

    useLayoutEffect(() => {
        if (!zoomed) return;
        const wrapper = wrapperRef.current;
        const view = wrapper?.ownerDocument.defaultView;
        if (!wrapper || !view) return;

        // Discord memoizes the pan and minimap styles using the clamp callback.
        const relaxed = new Set<HTMLElement>();
        const update = () => {
            const stage = wrapper.isConnected ? getExpandedStage(wrapper) : null;
            const next = new Set<HTMLElement>();
            for (let parent = wrapper.parentElement; stage && parent && parent !== stage; parent = parent.parentElement) {
                next.add(parent);
                if (!relaxed.has(parent)) {
                    parent.setAttribute("data-vc-stream-zoom-unclip", "");
                    relaxed.add(parent);
                }
            }
            for (const parent of relaxed) {
                if (!next.has(parent)) {
                    parent.removeAttribute("data-vc-stream-zoom-unclip");
                    relaxed.delete(parent);
                }
            }

            const viewport = getViewport(wrapper);
            wrapper.style.setProperty("--vc-stream-zoom-clip", viewport.clip);
            setViewportVersion(JSON.stringify(viewport));
        };
        const observer = new view.ResizeObserver(update);
        const frame = wrapper.closest(playerFrame);
        const tile = frame?.closest(tileFrame);
        observer.observe(wrapper);
        if (frame) observer.observe(frame);
        if (tile) observer.observe(tile);
        const stage = getExpandedStage(wrapper);
        if (stage) observer.observe(stage);
        wrapper.addEventListener("resize", update, true);
        view.addEventListener("resize", update);
        update();

        return () => {
            observer.disconnect();
            for (const parent of relaxed) parent.removeAttribute("data-vc-stream-zoom-unclip");
            wrapper.style.removeProperty("--vc-stream-zoom-clip");
            wrapper.removeEventListener("resize", update, true);
            view.removeEventListener("resize", update);
        };
    }, [wrapperRef, zoomed]);

    return viewportVersion;
}

migratePluginSettings("StreamZoom", "StreamZoomFill");

export default definePlugin({
    name: "StreamZoom",
    description: "Étend le zoom des partages d’écran et des caméras à tout le lecteur, bandes noires comprises.",
    authors: [ofau, najette],
    restartNeeded: true,

    patches: [
        {
            find: /enableZoom:\i,children:/,
            all: true,
            replacement: {
                match: /(\i=)(\i)\.type===(\i)\.lp\.STREAM&&(\i)(;return\(0,\i\.jsx\)\()/,
                replace: "$1$4&&($2.type===$3.lp.STREAM||$2.type===$3.lp.USER&&$2.streamId!=null)$5",
            },
        },
        {
            find: '"zoom-controls"',
            all: true,
            replacement: {
                match: /((\i)&&(\i)===(\i)\.lp\.STREAM&&\([^;]{1,520}?,)(\i\.push\(\(0,\i\.jsx\)\(\i\.A,\{streamId:\i,paused:\i\},"zoom-controls"\)\))(\)),/,
                replace: "$1$5$6,$2&&$3===$4.lp.USER&&$5,",
            },
        },
        {
            find: /videoSpinnerContext:[^{}]{1,125}\.SELF_VIDEO:\i\.\i\.REMOTE_VIDEO/,
            all: true,
            replacement: {
                match: /\(0,\i\.jsx\)\((\i\.A),(\{onResize:\i,wrapperClassName:[^{}]{1,130},className:\i\.\i,mirror:\i,streamId:\i,videoComponent:\i,fit:\i,videoSpinnerContext:[^{}]{1,125},paused:\i,userId:\i\.id\}),(\i)\)/,
                replace: "$self.renderCameraVideo($1,$2,$3)",
            },
        },
        {
            find: "clampPanOffset:()=>",
            replacement: {
                match: /let (\i)=(\i)\.useCallback\(\((\i),(\i)\)=>\{(if\(null==(\i)\.current\)return \i;)let \i=\4\?\?(\i),\i=\6\.current\.clientWidth,\i=\6\.current\.clientHeight,\i=\i\*\(\i-1\)\/2,\i=\i\*\(\i-1\)\/2;return\{x:\(0,\i\.clamp\)\(\3\.x,-\i,\i\),y:\(0,\i\.clamp\)\(\3\.y,-\i,\i\)\}\},\[\7\]\)/,
                replace: "let vcViewportVersion=$self.useViewportVersion($6,$7>1),$1=$2.useCallback(($3,$4)=>{$5return $self.clampPan($6.current,$4??$7,$3)},[$7,vcViewportVersion])",
            },
        },
        {
            find: '"--custom-zoom-scale"',
            group: true,
            replacement: [
                {
                    match: /(let \i=)(\i\.memo\(function\(\i\)\{let\{\.\.\.\i\}=\i,\{streamId:\i,onResize:\i,wrapperClassName:\i\}=[\s\S]{1,420}?clampPanOffset:\i\}=\i\.useContext\((\i\.\i)\)[\s\S]{1,7000}?wrapperClassName:void 0\}\)\}\)\}\)\}\))(?=;var)/,
                    replace: "$1$self.registerCameraRenderer($2,$3)",
                },
                {
                    match: /(\{ref:(\i),className:\i\(\)\(\i\.\i,\i,\{\[\i\.\i\]:(\i&&\i),\[\i\.\i\]:\i\}\)),onMouseDown:/,
                    replace: "$1,...$self.viewportProps($3),onMouseDown:",
                },
            ],
        },
        {
            find: '"--custom-zoom-minimap-width"',
            group: true,
            replacement: [
                {
                    match: /(\.useCallback\()(\i)(=>\{if\(null==\i\.current\|\|null==(\i)\.current\)return;)let (\i)=(\i)\.current\.getBoundingClientRect\(\),\i=\4\.current\.clientWidth,\i=\4\.current\.clientHeight,\i=\2\.x-\5\.left,\i=\2\.y-\5\.top;(\i)\((\i)\(\{x:\(\.5-\i\/\5\.width\)\*\i\*(\i),y:\(\.5-\i\/\5\.height\)\*\i\*\9\}\)\)/,
                    replace: "$1$2$3let $5=$6.current.getBoundingClientRect();$7($8($self.minimapPan($4.current,$9,($2.x-$5.left)/$5.width,($2.y-$5.top)/$5.height)))",
                },
                {
                    match: /let \i=null!=(\i)\.current\?\1\.current\.clientWidth:1,\i=null!=\1\.current\?\1\.current\.clientHeight:1,(\i)=1\/(\i),(\i)=1\/\3,(\i)=\.5-(\i)\.x\/\(\i\*\3\),(\i)=\.5-\6\.y\/\(\i\*\3\);return(\{"--custom-zoom-indicator-left")/,
                    replace: "let {width:$2,height:$4,x:$5,y:$7}=$self.minimapIndicator($1.current,$3,$6);return$8",
                },
                {
                    match: /("--custom-zoom-indicator-transition":.{0,250}?\},\[)([^[]+?)\]\)/,
                    replace: "$1$2,vcViewportClamp])",
                },
                {
                    match: /(setPanOffset:\i,clampPanOffset:(\i)\}=\i\.useContext\(\i\.\i\),)/,
                    replace: "$1vcViewportClamp=$2,",
                },
            ],
        },
    ],

    registerCameraRenderer(Video: VideoComponent, context: Context<{ enabled: boolean; }>) {
        cameraRenderer = { Video, context };
        return Video;
    },

    renderCameraVideo(native: VideoComponent, videoProps: VideoProps, key: Key | null) {
        if (!cameraRenderer) return React.createElement(native, { ...videoProps, key });
        return React.createElement(CameraVideo, { renderer: cameraRenderer, native, videoProps, key });
    },

    useViewportVersion,
    clampPan,

    viewportProps(zoomed: boolean) {
        if (!zoomed) return {};
        return {
            "data-vc-stream-zoom-fill": "",
        };
    },

    minimapPan(wrapper: HTMLElement, zoom: number, x: number, y: number): Point {
        const viewport = getViewport(wrapper);
        return {
            x: viewport.centerX + (0.5 - x) * viewport.pictureWidth * zoom,
            y: viewport.centerY + (0.5 - y) * viewport.pictureHeight * zoom,
        };
    },

    minimapIndicator(wrapper: HTMLElement | null, zoom: number, requestedPan: Point) {
        if (!wrapper) return { x: 0.5, y: 0.5, width: 1, height: 1 };
        const viewport = getViewport(wrapper);
        const pan = clampPan(wrapper, zoom, requestedPan, viewport);
        const width = viewport.pictureWidth * zoom;
        const height = viewport.pictureHeight * zoom;
        return {
            width: Math.min(1, viewport.width / width),
            height: Math.min(1, viewport.height / height),
            x: 0.5 + (viewport.centerX - pan.x) / width,
            y: 0.5 + (viewport.centerY - pan.y) / height,
        };
    },

    start() {
        startUpdater("StreamZoom", "StreamZoom");
    },

    stop() {
        stopUpdater();
    },
});
