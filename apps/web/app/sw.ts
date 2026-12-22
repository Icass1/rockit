/// <reference lib="esnext" />
/// <reference lib="webworker" />
import {
    DocumentSnapshots,
    REFRESH_SNAPSHOTS_MESSAGE,
} from "@rockit/platform-browser/offline/documentSnapshots";
import { defaultCache } from "@serwist/turbopack/worker";
import type {
    PrecacheEntry,
    RouteHandlerCallbackOptions,
    SerwistGlobalConfig,
} from "serwist";
import {
    CacheableResponsePlugin,
    CacheFirst,
    ExpirationPlugin,
    NetworkFirst,
    NetworkOnly,
    Serwist,
    StaleWhileRevalidate,
} from "serwist";

declare global {
    interface WorkerGlobalScope extends SerwistGlobalConfig {
        __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
    }
}
declare const self: ServiceWorkerGlobalScope;

const precacheEntries = self.__SW_MANIFEST;

/** Identifies this build: its precache list names every hashed asset. */
function buildId(): string {
    let hash = 0;
    for (const char of JSON.stringify(precacheEntries ?? []))
        hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
    return (hash >>> 0).toString(36);
}

const snapshots = new DocumentSnapshots(buildId());
// Shared, so Serwist gives both routes below the same offline fallback.
const networkDocument = new NetworkOnly();

// Let the browser handle media and byte ranges directly. Even NetworkOnly
// routes pass streaming responses through the worker's fetch event, which can
// interfere with cross-origin partial responses and long-running playback.
self.addEventListener("fetch", (event) => {
    const { request } = event;
    if (
        request.headers.has("range") ||
        request.destination === "audio" ||
        request.destination === "video"
    ) {
        event.stopImmediatePropagation();
    }
});

const runtimeCaching = [
    {
        matcher: ({ url }: { url: URL }) =>
            url.origin !== self.location.origin &&
            url.pathname.startsWith("/media/collection/"),
        handler: new NetworkFirst({
            cacheName: "rockit-collections",
            networkTimeoutSeconds: 3,
            plugins: [
                new CacheableResponsePlugin({ statuses: [200] }),
                new ExpirationPlugin({
                    maxEntries: 100,
                    maxAgeSeconds: 7 * 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Session — NetworkFirst with short timeout (falls back to SW cache if offline/slow)
    {
        matcher: ({ url }: { url: URL }) =>
            url.origin !== self.location.origin &&
            url.pathname === "/user/session",
        handler: new NetworkFirst({
            cacheName: "rockit-session",
            networkTimeoutSeconds: 3,
            plugins: [
                new ExpirationPlugin({
                    maxEntries: 1,
                    maxAgeSeconds: 7 * 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Vocabulary — StaleWhileRevalidate (serve cache immediately, update in background)
    {
        matcher: ({ url }: { url: URL }) =>
            url.origin !== self.location.origin &&
            url.pathname.startsWith("/vocabulary/"),
        handler: new StaleWhileRevalidate({
            cacheName: "rockit-vocabulary",
            plugins: [
                new ExpirationPlugin({
                    maxEntries: 1,
                    maxAgeSeconds: 30 * 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Detail lookups — StaleWhileRevalidate.
    // Content is keyed by publicId and effectively immutable, so serving a
    // cached copy instantly and revalidating in the background is safe:
    // metadata changes become visible on the visit after next.
    {
        matcher: ({ url }: { url: URL }) =>
            /^\/(media\/(song|album|artist|playlist|station|video)|rockit\/(song|album)|radio\/station|spotify\/(track|album|artist|playlist)|youtube\/(video|chanel)|lrclib\/lyrics)\//.test(
                url.pathname
            ),
        handler: new StaleWhileRevalidate({
            cacheName: "rockit-details",
            plugins: [
                new ExpirationPlugin({
                    maxEntries: 500,
                    maxAgeSeconds: 7 * 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Screen hooks own account-scoped snapshots and apply the live response.
    // Never turn their refresh request into a stale service worker response.
    {
        matcher: ({ url }: { url: URL }) =>
            url.pathname === "/stats/home" ||
            url.pathname === "/user/library/medias",
        handler: new NetworkOnly(),
    },
    // Changing lists — NetworkFirst with a short timeout so a slow or flaky
    // network falls back to the cached snapshot instead of hanging forever.
    {
        matcher: ({ url }: { url: URL }) =>
            url.pathname.startsWith("/stats/") ||
            url.pathname.startsWith("/featured/") ||
            url.pathname === "/user/library/medias" ||
            url.pathname === "/user/liked-media" ||
            url.pathname === "/bookmark/list",
        handler: new NetworkFirst({
            cacheName: "rockit-lists",
            networkTimeoutSeconds: 3,
            plugins: [
                new ExpirationPlugin({
                    maxEntries: 50,
                    maxAgeSeconds: 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Catch-all for other cross-origin requests — no caching
    {
        matcher: ({ url, request }: { url: URL; request: Request }) =>
            url.origin !== self.location.origin ||
            (url.pathname.startsWith("/api/") &&
                request.destination !== "document"),
        handler: new NetworkOnly(),
    },
    {
        matcher: ({ request }: { url: URL; request: Request }) =>
            request.destination === "image",
        handler: new CacheFirst({
            cacheName: "rockit-images",
            plugins: [
                new ExpirationPlugin({
                    maxEntries: 300,
                    maxAgeSeconds: 30 * 24 * 60 * 60,
                    purgeOnQuotaError: true,
                }),
            ],
        }),
    },
    // Kept pages open at once. They hold one account's data, so signing in or
    // out deletes them, and the page renews what may have changed since.
    {
        matcher: ({
            url,
            request,
            sameOrigin,
        }: {
            url: URL;
            request: Request;
            sameOrigin: boolean;
        }) =>
            sameOrigin && request.mode === "navigate" && snapshots.handles(url),
        handler: async (options: RouteHandlerCallbackOptions) =>
            (await snapshots
                .match(new URL(options.request.url))
                .catch(() => undefined)) ?? networkDocument.handle(options),
    },
    {
        matcher: ({
            request,
            sameOrigin,
        }: {
            request: Request;
            sameOrigin: boolean;
        }) =>
            sameOrigin &&
            (request.headers.get("RSC") === "1" ||
                request.destination === "document"),
        // Other authenticated HTML/RSC is never replayed across accounts/router trees.
        handler: networkDocument,
    },
    ...defaultCache,
];

const serwist = new Serwist({
    precacheEntries,
    skipWaiting: true,
    clientsClaim: true,
    navigationPreload: true,
    runtimeCaching,
    fallbacks: {
        entries: [
            {
                url: "/~offline",
                matcher({ request }: { request: Request }) {
                    return request.destination === "document";
                },
            },
        ],
    },
});

// A new build renders its own pages before it replaces the previous worker, so
// the first visit after a deployment is as fast as any other.
self.addEventListener("install", (event) => {
    event.waitUntil(snapshots.prepare().catch(() => undefined));
});

// Remove personalized documents cached by previous worker versions.
self.addEventListener("activate", (event) => {
    event.waitUntil(
        Promise.all([
            caches.delete("rockit-pages"),
            snapshots.discardOtherBuilds(),
        ])
    );
});

self.addEventListener("message", (event) => {
    const data = event.data as { type?: unknown } | null;
    if (data?.type === REFRESH_SNAPSHOTS_MESSAGE)
        event.waitUntil(snapshots.refresh());
});

serwist.addEventListeners();
