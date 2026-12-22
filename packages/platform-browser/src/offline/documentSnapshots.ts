/**
 * Pages the service worker keeps rendered for the signed-in user, so opening
 * them shows their content at once instead of waiting for the network.
 * Shared by the service worker, the page and the Next.js server.
 */

/** One cache per build: a document only runs with the scripts it was built with. */
export const DOCUMENT_CACHE_PREFIX = "rockit-documents-";
/** The pages kept, by exact path. */
export const SNAPSHOT_PATHS: readonly string[] = ["/library"];
/** Sent by the service worker when it asks the server for a page to keep. */
export const SNAPSHOT_REQUEST_HEADER = "x-rockit-snapshot";
/** The page's answer: ``ready`` to keep it, ``signed-out`` to drop the kept one. */
export const SNAPSHOT_META_NAME = "rockit-snapshot";
/** Message that asks the service worker to renew the pages it keeps. */
export const REFRESH_SNAPSHOTS_MESSAGE = "rockit:refresh-snapshots";

/** What a rendered page says about keeping it, or null when it says nothing. */
export function snapshotState(html: string): "ready" | "signed-out" | null {
    const content = html.match(
        new RegExp(`<meta name="${SNAPSHOT_META_NAME}" content="([^"]+)"`)
    )?.[1];
    return content === "ready" || content === "signed-out" ? content : null;
}

/** Drop every kept page: they hold one account's data. */
export async function clearDocumentSnapshots(): Promise<void> {
    if (typeof caches === "undefined") return;
    const names = await caches.keys();
    await Promise.all(
        names
            .filter((name) => name.startsWith(DOCUMENT_CACHE_PREFIX))
            .map((name) => caches.delete(name))
    );
}

/** The service worker's side: serves, renews and replaces the kept pages. */
export class DocumentSnapshots {
    private running: Promise<void> | null = null;
    private again = false;
    private readonly cacheName: string;

    /** ``build`` must change with every build of the application. */
    constructor(build: string) {
        this.cacheName = `${DOCUMENT_CACHE_PREFIX}${build}`;
    }

    /** The kept page for a navigation, if this build has one. */
    async match(url: URL): Promise<Response | undefined> {
        // Opening the cache would create it; matching by name does not.
        return caches.match(url.pathname, { cacheName: this.cacheName });
    }

    /** Whether a navigation may be answered with a kept page. */
    handles(url: URL): boolean {
        return url.search === "" && SNAPSHOT_PATHS.includes(url.pathname);
    }

    /** Fetch every page again. Calls made meanwhile share one further round. */
    refresh(): Promise<void> {
        if (this.running) {
            this.again = true;
            return this.running;
        }
        this.running = (async () => {
            do {
                this.again = false;
                await Promise.all(
                    SNAPSHOT_PATHS.map((path) =>
                        this.renew(path).catch(() => undefined)
                    )
                );
            } while (this.again);
        })().finally(() => {
            this.running = null;
        });
        return this.running;
    }

    /** While installing: have this build's pages ready before it takes over. */
    async prepare(): Promise<void> {
        await this.refresh();
    }

    /** Once active: drop the pages of earlier builds, whose scripts are gone. */
    async discardOtherBuilds(): Promise<void> {
        const names = await caches.keys();
        await Promise.all(
            names
                .filter(
                    (name) =>
                        name.startsWith(DOCUMENT_CACHE_PREFIX) &&
                        name !== this.cacheName
                )
                .map((name) => caches.delete(name))
        );
    }

    private async renew(path: string): Promise<void> {
        // Opened before the request on purpose. Signing out deletes the cache,
        // which detaches this handle: a page that arrives afterwards is written
        // to the deleted cache and never reaches the next account.
        const cache = await caches.open(this.cacheName);
        const response = await fetch(path, {
            headers: { [SNAPSHOT_REQUEST_HEADER]: "1" },
            credentials: "same-origin",
            cache: "no-store",
        });
        if (!response.ok || response.redirected) return;
        const html = await response.text();
        const state = snapshotState(html);
        if (state === "signed-out") await cache.delete(path);
        if (state !== "ready") return;
        await cache.put(
            path,
            new Response(html, {
                headers: { "content-type": "text/html; charset=utf-8" },
            })
        );
    }
}
