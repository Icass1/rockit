import { useCallback, useEffect, useState } from "react";
import type { SyncRejection } from "@rockit/shared/models/interfaces/syncEngine";
import { useSyncAtom, useSyncClient } from "./useSyncClient";

/** How long a rejection stays on screen unless dismissed, in milliseconds. */
export const SYNC_REJECTION_VISIBLE_MS = 6000;

/**
 * The latest rejected mutation until it is dismissed or times out. Its effect
 * is already undone; this only tells the user why.
 */
export function useSyncRejection(visibleMs = SYNC_REJECTION_VISIBLE_MS): {
    rejection: SyncRejection | null;
    dismiss: () => void;
} {
    const latest = useSyncAtom(useSyncClient().rejections);
    const [dismissed, setDismissed] = useState<string | null>(null);
    const rejection = latest && latest.mutationId !== dismissed ? latest : null;
    const dismiss = useCallback(() => {
        if (latest) setDismissed(latest.mutationId);
    }, [latest]);
    useEffect(() => {
        if (!rejection) return;
        const timer = setTimeout(
            () => setDismissed(rejection.mutationId),
            visibleMs
        );
        return () => clearTimeout(timer);
    }, [rejection, visibleMs]);
    return { rejection, dismiss };
}
