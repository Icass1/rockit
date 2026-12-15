"use client";

import { useEffect, useState, type JSX } from "react";
import {
    useSyncAtom,
    useSyncClient,
    useSyncStatus,
} from "@rockit/ui/headless/sync";

const PHASE_LABEL: Record<string, string> = {
    connecting: "Connecting",
    bootstrapping: "Downloading",
    "catching-up": "Catching up",
    live: "Live",
    offline: "Offline: changes will sync later",
    unauthorized: "Signed out",
    "signed-out": "Signed out",
    error: "Sync error",
    loading: "Loading",
};

const REJECTION_LABEL: Record<string, string> = {
    SYNC_PLAYLIST_NAME_REQUIRED: "A playlist needs a name.",
    SYNC_PLAYLIST_NAME_TOO_LONG: "That name is too long.",
    SYNC_PLAYLIST_FORBIDDEN: "You can't edit this playlist.",
    SYNC_PLAYLIST_NOT_FOUND: "That playlist no longer exists.",
    SYNC_PLAYLIST_SELF_REFERENCE: "A playlist can't contain itself.",
    SYNC_MEDIA_NOT_FOUND: "That item no longer exists.",
    SYNC_PUBLIC_ID_TAKEN: "Couldn't create the playlist. Try again.",
    SYNC_INVALID_PUBLIC_ID: "Couldn't create the playlist. Try again.",
};

export function StatusBar(): JSX.Element {
    const client = useSyncClient();
    const status = useSyncStatus();
    const rejection = useSyncAtom(client.rejections);
    const [visibleRejection, setVisibleRejection] = useState<string | null>(
        null
    );

    useEffect(() => {
        if (!rejection) return;
        setVisibleRejection(
            `Change undone. ${REJECTION_LABEL[rejection.error] ?? "The server refused it."}`
        );
        const timer = setTimeout(() => setVisibleRejection(null), 4000);
        return () => clearTimeout(timer);
    }, [rejection]);

    const live = status.phase === "live";
    return (
        <footer className="fixed inset-x-0 bottom-0 border-t border-neutral-800 bg-neutral-950/90 px-4 py-2 text-xs text-neutral-400 backdrop-blur">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-1">
                <span className="flex items-center gap-2" role="status">
                    <span
                        aria-hidden
                        className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-amber-500"}`}
                    />
                    {PHASE_LABEL[status.phase] ?? status.phase}
                </span>
                <span>cursor {status.cursor ?? "–"}</span>
                <span>{status.pendingMutations} pending</span>
                {status.storagePersisted === false && (
                    <span>storage may be evicted</span>
                )}
                {visibleRejection && (
                    <span role="alert" className="text-red-400">
                        {visibleRejection}
                    </span>
                )}
            </div>
        </footer>
    );
}
