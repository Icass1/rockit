"use client";

import { useContext, useEffect } from "react";
import { REFRESH_SNAPSHOTS_MESSAGE } from "@rockit/platform-browser/offline/documentSnapshots";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { useQueueManager } from "@/components/providers/QueueProvider";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";

/** Lets the page's own requests finish first, and groups bursts of changes. */
const REFRESH_DELAY_MS = 3000;
/** What the kept pages show of the synced copy. */
const SHOWN_TABLES: readonly string[] = [
    SYNC_TABLES.library,
    SYNC_TABLES.collections,
    SYNC_TABLES.media,
    SYNC_TABLES.albums,
    SYNC_TABLES.artists,
];

function requestRefresh(): void {
    const message = { type: REFRESH_SNAPSHOTS_MESSAGE };
    const { controller, ready } = navigator.serviceWorker;
    if (controller) controller.postMessage(message);
    else void ready.then(({ active }) => active?.postMessage(message));
}

/**
 * Keeps the pages the service worker opens from the device up to date: renewed
 * once per visit, whenever something they show changes, and when the user
 * leaves with changes not yet renewed (such as another current song).
 */
export function useDocumentSnapshots(): void {
    const client = useContext(SyncClientContext);
    const { userManager, navigationPinsManager } = useRuntimeServices();
    const queueManager = useQueueManager();
    useEffect(() => {
        if (!client || !("serviceWorker" in navigator)) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let outdated = false;
        let visited = false;
        const refresh = (): void => {
            clearTimeout(timer);
            timer = undefined;
            outdated = false;
            // A signed-out page has nothing to keep.
            if (userManager.sessionAtom.get()) requestRefresh();
        };
        const schedule = (): void => {
            outdated = true;
            timer ??= setTimeout(refresh, REFRESH_DELAY_MS);
        };
        const markOutdated = (): void => {
            outdated = true;
        };
        const onHidden = (): void => {
            if (document.visibilityState === "hidden" && outdated) refresh();
        };
        const onStatus = (): void => {
            if (visited || client.status.get().phase !== "live") return;
            visited = true;
            schedule();
        };
        onStatus();
        const cleanups = [
            client.status.listen(onStatus),
            client.onServerChanges((tables) => {
                if (!tables || SHOWN_TABLES.some((name) => tables.has(name)))
                    schedule();
            }),
            userManager.sessionAtom.listen(schedule),
            navigationPinsManager.pinsAtom.listen(schedule),
            queueManager.currentMediaAtom.listen(markOutdated),
        ];
        window.addEventListener("rockit:language-changed", schedule);
        document.addEventListener("visibilitychange", onHidden);
        return () => {
            clearTimeout(timer);
            for (const cleanup of cleanups) cleanup();
            window.removeEventListener("rockit:language-changed", schedule);
            document.removeEventListener("visibilitychange", onHidden);
        };
    }, [client, userManager, queueManager, navigationPinsManager]);
}
