import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { SYNC_INDEXES } from "../../../packages/shared/src/lib/sync/domain/tables/syncTableNames";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";

const ADDED = "2026-01-01T00:00:00Z";

function collection(publicId: string, entries: string[]) {
    return {
        publicId,
        summary: { type: "playlist", name: publicId },
        entries: entries.map((entry) => ({
            publicId: entry,
            type: "song",
            addedAt: ADDED,
        })),
    };
}

const createStore = () => new SyncStore(new Map(), ROCKIT_SYNC_TABLES);

describe("Rockit sync indexes", () => {
    it("files albums and playlists under each media they hold", () => {
        const store = createStore();
        store.applyConfirmed([
            {
                table: "collections",
                key: "p1",
                value: collection("p1", ["s1", "s2"]),
            },
            {
                table: "collections",
                key: "p2",
                value: collection("p2", ["s2"]),
            },
        ]);
        expect(store.index(SYNC_INDEXES.collectionsByEntry, "s1")).toEqual([
            "p1",
        ]);
        expect(store.index(SYNC_INDEXES.collectionsByEntry, "s2")).toEqual([
            "p1",
            "p2",
        ]);
        store.applyConfirmed([
            {
                table: "collections",
                key: "p1",
                value: collection("p1", ["s1"]),
            },
        ]);
        expect(store.index(SYNC_INDEXES.collectionsByEntry, "s2")).toEqual([
            "p2",
        ]);
    });

    it("files library items by media type", () => {
        const store = createStore();
        const item = (publicId: string, type: string) => ({
            table: "library",
            key: publicId,
            value: { publicId, type, addedAt: ADDED },
        });
        store.applyConfirmed([
            item("p1", "playlist"),
            item("a1", "album"),
            item("p2", "playlist"),
        ]);
        expect(store.index(SYNC_INDEXES.libraryByType, "playlist")).toEqual([
            "p1",
            "p2",
        ]);
        store.applyConfirmed([{ table: "library", key: "p1", value: null }]);
        expect(store.index(SYNC_INDEXES.libraryByType, "playlist")).toEqual([
            "p2",
        ]);
        expect(store.index(SYNC_INDEXES.libraryByType, "album")).toEqual([
            "a1",
        ]);
    });

    it("files songs by album and leaves other media out", () => {
        const store = createStore();
        const song = (publicId: string, album: string) => ({
            table: "media",
            key: publicId,
            value: {
                publicId,
                media: { type: "song", album: { publicId: album } },
            },
        });
        store.applyConfirmed([
            song("s1", "al1"),
            song("s2", "al1"),
            song("s3", "al2"),
            {
                table: "media",
                key: "v1",
                value: { publicId: "v1", media: { type: "video" } },
            },
        ]);
        expect(store.index(SYNC_INDEXES.mediaByAlbum, "al1")).toEqual([
            "s1",
            "s2",
        ]);
        store.applyConfirmed([song("s2", "al2")]);
        expect(store.index(SYNC_INDEXES.mediaByAlbum, "al1")).toEqual(["s1"]);
        expect(store.index(SYNC_INDEXES.mediaByAlbum, "al2")).toEqual([
            "s3",
            "s2",
        ]);
    });
});
