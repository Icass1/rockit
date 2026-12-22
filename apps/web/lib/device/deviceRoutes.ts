import type { DeviceRoute } from "@/models/types/deviceRoute";

/** The document every device route opens from; it holds no personal data. */
export const APP_SHELL_PATH = "/app-shell";

/** Lists under ``/playlist/`` that the server builds and the device lacks. */
const SERVER_PLAYLISTS = new Set([
    "most-listened",
    "last-month",
    "recent-mix",
    "year-recap",
    "latest-downloads",
]);

function decode(segment: string): string | null {
    try {
        return decodeURIComponent(segment);
    } catch {
        return null;
    }
}

/**
 * The screen a path shows from the device's synced copy, or null when the
 * server renders it. The service worker and the router both ask this, so a
 * screen moves to the device by being added here and in ``DeviceScreens``.
 */
export function matchDeviceRoute(pathname: string): DeviceRoute | null {
    const [section, id, ...rest] = pathname.split("/").filter(Boolean);
    if (rest.length > 0) return null;
    if (section === "library" && id === undefined) return { screen: "library" };
    if ((section !== "album" && section !== "playlist") || !id) return null;
    if (section === "playlist") {
        if (id === "liked") return { screen: "liked" };
        if (SERVER_PLAYLISTS.has(id)) return null;
    }
    const publicId = decode(id);
    return publicId ? { screen: section, publicId } : null;
}

/** ``matchDeviceRoute`` for a link's href; other origins never match. */
export function isDeviceHref(href: string): boolean {
    if (!href.startsWith("/") || href.startsWith("//")) return false;
    return matchDeviceRoute(href.split(/[?#]/, 1)[0]) !== null;
}
