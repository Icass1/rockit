import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { SNAPSHOT_REQUEST_HEADER } from "@rockit/platform-browser/offline/documentSnapshots";
import type { ShellSnapshot } from "@/models/interfaces/shellSnapshot";
import { ServerHttp } from "@/lib/api/server";

/**
 * Whether the service worker asks for this page to keep it. Nobody waits for
 * that response, so it may include data too slow for a normal page load.
 */
export const isSnapshotRequest = cache(async (): Promise<boolean> =>
    (await headers()).has(SNAPSHOT_REQUEST_HEADER)
);

/**
 * Whether the browser loads the page itself. A navigation inside the app asks
 * for the same route, but only needs its components.
 */
export const isDocumentRequest = cache(
    async (): Promise<boolean> =>
        (await headers()).get("accept")?.includes("text/html") ?? false
);

export async function getShellSnapshot(): Promise<ShellSnapshot> {
    const [pins, streak] = await Promise.all([
        ServerHttp.getNavigationPinsAsync(),
        ServerHttp.getStreak(),
    ]);
    return {
        pins: pins.isOk() ? pins.result.pins : [],
        streak: streak.isOk() ? streak.result.currentStreak : null,
    };
}
