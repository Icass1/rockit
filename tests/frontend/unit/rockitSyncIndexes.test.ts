import { describe, expect, it } from "vitest";
import {
    ROCKIT_SYNC_TABLES,
    SYNC_INDEXES,
} from "../../../packages/shared/src/lib/sync/rockitSync";
import { SyncStore } from "../../../packages/shared/src/lib/sync/syncStore";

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
});
