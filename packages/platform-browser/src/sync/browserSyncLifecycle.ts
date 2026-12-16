/**
 * Browser lifecycle signals for the sync engine, shared by the Next app and
 * the PWA. Each returns a cleanup.
 */

/** Calls ``listener`` when the page is shown again or the network comes back. */
export function subscribeToBrowserResume(listener: () => void): () => void {
    const onVisibility = (): void => {
        if (document.visibilityState === "visible") listener();
    };
    window.addEventListener("online", listener);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
        window.removeEventListener("online", listener);
        document.removeEventListener("visibilitychange", onVisibility);
    };
}

/**
 * Calls ``listener`` when the page is hidden or unloaded: the last moment to
 * send the outbox before the browser may freeze or discard the page.
 */
export function subscribeToBrowserBackground(listener: () => void): () => void {
    const onVisibility = (): void => {
        if (document.visibilityState === "hidden") listener();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", listener);
    return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pagehide", listener);
    };
}
