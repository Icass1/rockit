import type { SyncLogger } from "@rockit/shared/models/interfaces/syncEngine";

/**
 * ``NEXT_PUBLIC_SYNC_DEBUG`` turns on the sync engine's console log:
 * ``1``/``true`` logs every event with its counts and timings, ``verbose``
 * also prints each message's full payload. Unset or anything else: silent.
 * Next inlines the value at build time, so changing it needs a restart.
 */
const SYNC_DEBUG = process.env.NEXT_PUBLIC_SYNC_DEBUG?.trim().toLowerCase();

const LABEL_STYLE = "color:#ee1086;font-weight:bold";
const IN_STYLE = "color:#2f9e44;font-weight:bold";
const OUT_STYLE = "color:#1971c2;font-weight:bold";
const PLAIN_STYLE = "font-weight:bold";

/** The sync engine's console log, or undefined when it is turned off. */
export function createSyncDebugLogger(): SyncLogger | undefined {
    if (typeof window === "undefined") return undefined;
    const verbose = SYNC_DEBUG === "verbose";
    if (!verbose && SYNC_DEBUG !== "1" && SYNC_DEBUG !== "true")
        return undefined;
    const origin = performance.now();
    return {
        log(event, details, payload) {
            const at = `+${Math.round(performance.now() - origin)}ms`;
            const style = event.startsWith("←")
                ? IN_STYLE
                : event.startsWith("→")
                  ? OUT_STYLE
                  : PLAIN_STYLE;
            const args: unknown[] = [
                `%c[sync ${at}]%c ${event}`,
                LABEL_STYLE,
                style,
            ];
            if (details && Object.keys(details).length) args.push(details);
            if (verbose && payload !== undefined) args.push(payload);
            // Opt-in debug output, enabled only through NEXT_PUBLIC_SYNC_DEBUG.
            console.log(...args);
        },
    };
}
