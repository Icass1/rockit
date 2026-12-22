"use client";

import { useEffect, useState, type JSX, type ReactNode } from "react";
import { useSelectedLayoutSegments } from "next/navigation";
import type { DeviceBootState } from "@/models/interfaces/deviceBoot";
import { SHELL_MARK, startDeviceBoot } from "@/lib/device/deviceBoot";
import { APP_SHELL_PATH } from "@/lib/device/deviceRoutes";
import { clearSessionOffline } from "@/lib/offline/db";
import { THEME_COOKIE } from "@/lib/theme";
import { DeviceBootContext } from "@/components/Device/deviceBootContext";

/** Set for the one reload that follows a failed start, so it cannot loop. */
const RETRY_KEY = "rockit:shell-retry";

/**
 * Marks the document and applies the last theme before the first paint: the
 * shell itself is not personal.
 */
const SHELL_SCRIPT = `(()=>{const d=document.documentElement.dataset;d.${SHELL_MARK}="1";const m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);if(m)d.theme=m[1]})()`;

/**
 * Starts the app from this device when the service worker answered with the
 * app shell, and does nothing on a page the server rendered. The shell paints
 * nothing until the device's values are read, so no part of it is ever drawn
 * signed out or in another language.
 */
export function DeviceBoot({ children }: { children: ReactNode }): JSX.Element {
    const segments = useSelectedLayoutSegments();
    // The document decides, once: later navigations leave the shell's segment
    // but keep running in the document it started.
    const [fromShell] = useState(() =>
        segments.includes(APP_SHELL_PATH.slice(1))
    );
    const [boot, setBoot] = useState<DeviceBootState | null>();
    useEffect(() => {
        if (!fromShell) return;
        // The shell's own address shows nothing by itself.
        if (window.location.pathname === APP_SHELL_PATH) {
            window.location.replace("/");
            return;
        }
        let active = true;
        const start = async (): Promise<void> => {
            const state = await startDeviceBoot();
            if (!active) return;
            if (state) {
                sessionStorage.removeItem(RETRY_KEY);
                setBoot(state);
                return;
            }
            // Nobody is signed in here: the server has to answer this page.
            if (sessionStorage.getItem(RETRY_KEY)) {
                setBoot(null);
                return;
            }
            sessionStorage.setItem(RETRY_KEY, "1");
            await clearSessionOffline().catch(() => undefined);
            window.location.reload();
        };
        void start();
        return () => {
            active = false;
        };
    }, [fromShell]);
    if (fromShell && boot === undefined)
        return <script dangerouslySetInnerHTML={{ __html: SHELL_SCRIPT }} />;
    return (
        <DeviceBootContext value={boot ?? null}>{children}</DeviceBootContext>
    );
}
