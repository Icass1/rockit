import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    clearDocumentSnapshots,
    DocumentSnapshots,
    SNAPSHOT_REQUEST_HEADER,
    snapshotState,
} from "../../../packages/platform-browser/src/offline/documentSnapshots";

const url = new URL("https://rockit.test/library");
const page = (state: string | null, text: string) =>
    `<html><head>${state ? `<meta name="rockit-snapshot" content="${state}"/>` : ""}</head>${text}</html>`;

/** Like Cache Storage: a deleted cache's open handle still accepts writes. */
const stores = new Map<string, Map<string, Response>>();
const fetchMock = vi.fn<(path: string, init: RequestInit) => unknown>();
beforeEach(() => {
    stores.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("caches", {
        keys: async () => [...stores.keys()],
        delete: async (name: string) => stores.delete(name),
        match: async (path: string, { cacheName }: { cacheName: string }) =>
            stores.get(cacheName)?.get(path)?.clone(),
        open: async (name: string) => {
            const store = stores.get(name) ?? new Map<string, Response>();
            stores.set(name, store);
            return {
                put: async (path: string, response: Response) => {
                    store.set(path, response);
                },
                delete: async (path: string) => store.delete(path),
            };
        },
    });
});
const answer = (html: string, status = 200) =>
    fetchMock.mockResolvedValueOnce(new Response(html, { status }));
const kept = async (snapshots: DocumentSnapshots) =>
    (await snapshots.match(url))?.text();

describe("DocumentSnapshots", () => {
    it("keeps a page the server marks ready, asking for it as a snapshot", async () => {
        const snapshots = new DocumentSnapshots("a");
        expect(await kept(snapshots)).toBeUndefined();
        answer(page("ready", "mine"));
        await snapshots.refresh();
        expect(await kept(snapshots)).toContain("mine");
        const init = fetchMock.mock.calls[0][1];
        expect(init.headers).toEqual({ [SNAPSHOT_REQUEST_HEADER]: "1" });
    });

    it("answers only the exact pages it keeps", () => {
        const snapshots = new DocumentSnapshots("a");
        expect(snapshots.handles(url)).toBe(true);
        for (const path of ["/library?share=1", "/", "/library/other"])
            expect(snapshots.handles(new URL(path, url))).toBe(false);
    });

    it("keeps the last page through errors and drops it when signed out", async () => {
        const snapshots = new DocumentSnapshots("a");
        answer(page("ready", "mine"));
        await snapshots.refresh();
        answer("down", 503);
        await snapshots.refresh();
        answer(page(null, "backend unreachable"));
        await snapshots.refresh();
        fetchMock.mockRejectedValueOnce(new TypeError("offline"));
        await snapshots.refresh();
        expect(await kept(snapshots)).toContain("mine");
        answer(page("signed-out", ""));
        await snapshots.refresh();
        expect(await kept(snapshots)).toBeUndefined();
    });

    it("never stores a page that arrives after signing out", async () => {
        const snapshots = new DocumentSnapshots("a");
        let respond!: (response: Response) => void;
        fetchMock.mockReturnValueOnce(
            new Promise<Response>((resolve) => (respond = resolve))
        );
        const pending = snapshots.refresh();
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
        await clearDocumentSnapshots();
        respond(new Response(page("ready", "previous account")));
        await pending;
        expect(await kept(snapshots)).toBeUndefined();
    });

    it("prepares its own build's pages and then discards the others", async () => {
        const old = new DocumentSnapshots("old");
        answer(page("ready", "old build"));
        await old.refresh();
        const next = new DocumentSnapshots("new");
        answer(page("ready", "new build"));
        await next.prepare();
        expect(await kept(old)).toContain("old build");
        await next.discardOtherBuilds();
        expect(await kept(old)).toBeUndefined();
        expect(await kept(next)).toContain("new build");
    });

    it("renews once more for requests made while renewing", async () => {
        const snapshots = new DocumentSnapshots("a");
        for (const text of ["first", "second"]) answer(page("ready", text));
        await Promise.all([
            snapshots.refresh(),
            snapshots.refresh(),
            snapshots.refresh(),
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(await kept(snapshots)).toContain("second");
    });
});

it("reads the state only from the page's own tag", () => {
    expect(snapshotState(page("ready", ""))).toBe("ready");
    expect(snapshotState(page("other", ""))).toBeNull();
    expect(snapshotState("rockit-snapshot ready")).toBeNull();
});
