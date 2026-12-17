import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { selectCollection } from "../../../packages/shared/src/lib/sync/domain/selectors/collectionSelectors";
import { selectLibraryPlaylists } from "../../../packages/shared/src/lib/sync/domain/selectors/librarySelectors";
import { selectLikedMedia } from "../../../packages/shared/src/lib/sync/domain/selectors/likeSelectors";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";
import { SyncCollectionPager } from "../../../packages/shared/src/managers/syncCollectionPager";

const AT = "2026-01-01T00:00:00Z";

const entry = (publicId: string, type: string) => ({
    publicId,
    type,
    addedAt: AT,
});
const collection = (
    publicId: string,
    type: "album" | "playlist",
    entries: ReturnType<typeof entry>[]
) => ({
    table: "collections",
    key: publicId,
    value: {
        publicId,
        summary:
            type === "album"
                ? { type, publicId, name: `Album ${publicId}`, artists: [] }
                : {
                      type,
                      publicId,
                      name: `Playlist ${publicId}`,
                      owner: { name: "Owner" },
                  },
        entries,
    },
});
const song = (publicId: string, name = `Song ${publicId}`) => ({
    table: "media",
    key: publicId,
    value: {
        publicId,
        media: {
            type: "song",
            publicId,
            name,
            artists: [{ name: "Artist" }],
            album: { publicId: "a1", name: "Album a1" },
        },
    },
});
const library = (publicId: string, type: string, addedAt = AT) => ({
    table: "library",
    key: publicId,
    value: { publicId, type, addedAt },
});

function newClient(): SyncClient {
    return new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: ROCKIT_SYNC_TABLES,
        mutations: [],
    });
}

describe("selectCollection", () => {
    it("lists songs and nested lists in entry order", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed([
            collection("p1", "playlist", [
                entry("s2", "song"),
                entry("a1", "album"),
                entry("s1", "song"),
            ]),
            collection("a1", "album", [entry("s1", "song")]),
            song("s1"),
            song("s2"),
        ]);
        const view = selectCollection(store, "p1");
        expect(view?.summary.name).toBe("Playlist p1");
        expect(view?.media.map((item) => item.publicId)).toEqual([
            "s2",
            "a1",
            "s1",
        ]);
    });

    it("is null until the device holds the collection, and skips entries not here yet", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        expect(selectCollection(store, "a1")).toBeNull();
        store.applyConfirmed([
            collection("a1", "album", [
                entry("s1", "song"),
                entry("s2", "song"),
            ]),
            song("s2"),
        ]);
        expect(
            selectCollection(store, "a1")?.media.map((item) => item.publicId)
        ).toEqual(["s2"]);
    });
});

describe("selectLibraryPlaylists", () => {
    it("lists library playlists newest first", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed([
            library("p1", "playlist", "2026-01-01T00:00:00Z"),
            library("p2", "playlist", "2026-02-01T00:00:00Z"),
            library("a1", "album"),
            collection("p1", "playlist", []),
            collection("p2", "playlist", []),
            collection("a1", "album", []),
        ]);
        expect(
            selectLibraryPlaylists(store).map((item) => item.publicId)
        ).toEqual(["p2", "p1"]);
    });
});

describe("SyncCollectionPager", () => {
    it("lists the liked songs, newest like first, and searches them locally", () => {
        const client = newClient();
        const like = (publicId: string, addedAt: string) => ({
            table: "likes",
            key: publicId,
            value: { publicId, addedAt },
        });
        client.store.applyConfirmed([
            song("s1", "First"),
            song("s2", "Second"),
            like("s1", "2026-01-01T00:00:00Z"),
            like("s2", "2026-02-01T00:00:00Z"),
        ]);
        const pager = new SyncCollectionPager(
            "liked",
            client,
            selectLikedMedia
        );
        pager.start();
        expect(pager.state.get().media.map((item) => item.publicId)).toEqual([
            "s2",
            "s1",
        ]);
        pager.search("first");
        expect(pager.state.get().media.map((item) => item.publicId)).toEqual([
            "s1",
        ]);
        pager.search("");
        client.store.applyConfirmed([
            { table: "likes", key: "s2", value: null },
        ]);
        expect(pager.state.get().media.map((item) => item.publicId)).toEqual([
            "s1",
        ]);
        pager.dispose();
    });

    it("serves the whole collection as one page and follows changes while started", () => {
        const client = newClient();
        client.store.applyConfirmed([
            collection("p1", "playlist", [entry("s1", "song")]),
            song("s1"),
        ]);
        const pager = new SyncCollectionPager("p1", client);
        expect(pager.state.get()).toMatchObject({
            total: 1,
            hasMore: false,
            loading: false,
        });

        pager.start();
        client.store.applyConfirmed([
            collection("p1", "playlist", [
                entry("s1", "song"),
                entry("s2", "song"),
            ]),
            song("s2"),
        ]);
        expect(pager.state.get().media.map((item) => item.publicId)).toEqual([
            "s1",
            "s2",
        ]);

        pager.dispose();
        client.store.applyConfirmed([
            collection("p1", "playlist", [entry("s2", "song")]),
        ]);
        expect(pager.state.get().total).toBe(2);
        pager.start();
        expect(pager.state.get().total).toBe(1);
        pager.dispose();
    });

    it("filters by search at once and loads while the collection is missing", () => {
        const client = newClient();
        const pager = new SyncCollectionPager("a1", client);
        expect(pager.state.get().loading).toBe(true);

        pager.start();
        client.store.applyConfirmed([
            collection("a1", "album", [
                entry("s1", "song"),
                entry("s2", "song"),
            ]),
            song("s1", "Blue Monday"),
            song("s2", "Ceremony"),
        ]);
        expect(pager.state.get().loading).toBe(false);

        pager.search("blue");
        expect(pager.state.get().media.map((item) => item.publicId)).toEqual([
            "s1",
        ]);
        pager.search("");
        expect(pager.state.get().total).toBe(2);
        pager.dispose();
    });

    it("creates nested pagers from the same synced copy", () => {
        const client = newClient();
        client.store.applyConfirmed([
            collection("a1", "album", [entry("s1", "song")]),
            song("s1"),
        ]);
        const child = new SyncCollectionPager("p1", client).createChild("a1");
        expect(child).toBeInstanceOf(SyncCollectionPager);
        expect(child.state.get().media.map((item) => item.publicId)).toEqual([
            "s1",
        ]);
    });
});
