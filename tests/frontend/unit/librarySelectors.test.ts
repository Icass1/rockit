import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import {
    newestFirst,
    selectLibraryItems,
} from "../../../packages/shared/src/lib/sync/domain/selectors/librarySelectors";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";

const library = (publicId: string, type: string, addedAt: string) => ({
    table: "library",
    key: publicId,
    value: { publicId, type, addedAt },
});
const playlist = (publicId: string) => ({
    table: "collections",
    key: publicId,
    value: {
        publicId,
        summary: { type: "playlist", publicId, name: publicId },
        entries: [],
    },
});
const media = (publicId: string, type: string) => ({
    table: "media",
    key: publicId,
    value: {
        publicId,
        media: {
            type,
            publicId,
            name: publicId,
            albumPublicId: null,
            artistPublicIds: [],
        },
    },
});

describe("selectLibraryItems", () => {
    it("groups the library by kind, newest first, with each item's row", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed([
            library("s1", "song", "2026-01-01T00:00:00Z"),
            library("s2", "song", "2026-03-01T00:00:00Z"),
            library("p1", "playlist", "2026-02-01T00:00:00Z"),
            library("r1", "radio", "2026-02-01T00:00:00Z"),
            media("s1", "song"),
            media("s2", "song"),
            media("r1", "station"),
            playlist("p1"),
        ]);
        const items = selectLibraryItems(store);
        expect(items.songs.map((entry) => entry.item.publicId)).toEqual([
            "s2",
            "s1",
        ]);
        expect(items.songs[0].addedAt).toBe("2026-03-01T00:00:00Z");
        expect(items.playlists.map((entry) => entry.item.publicId)).toEqual([
            "p1",
        ]);
        expect(items.stations.map((entry) => entry.item.publicId)).toEqual([
            "r1",
        ]);
        expect(items.albums).toEqual([]);
        expect(items.videos).toEqual([]);
    });

    it("skips library items whose row has not arrived yet", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed([
            library("s1", "song", "2026-01-01T00:00:00Z"),
            library("s2", "song", "2026-01-02T00:00:00Z"),
            media("s1", "song"),
        ]);
        expect(
            selectLibraryItems(store).songs.map((entry) => entry.item.publicId)
        ).toEqual(["s1"]);
    });

    it("orders items saved together by id, as the server's render does", () => {
        const at = "2026-01-01T00:00:00Z";
        const entry = (publicId: string, addedAt = at) => ({
            item: { publicId },
            addedAt,
        });
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed(
            ["s3", "s1", "s2"].flatMap((id) => [
                library(id, "song", at),
                media(id, "song"),
            ])
        );
        const ids = ["s1", "s2", "s3"];
        expect(
            selectLibraryItems(store).songs.map((item) => item.item.publicId)
        ).toEqual(ids);
        // The same instant written differently is still the same instant.
        expect(
            newestFirst([
                entry("s2", "2026-01-01T00:00:00+00:00"),
                entry("s3"),
                entry("s1", "2026-01-01T00:00:00.000000Z"),
            ]).map((item) => item.item.publicId)
        ).toEqual(ids);
    });
});
