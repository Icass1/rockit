import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import {
    selectCollectionQueue,
    selectLibraryPlayback,
    selectLikedQueue,
    selectMediaQueue,
} from "../../../packages/shared/src/lib/sync/domain/selectors/queueSelectors";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";

const AT = "2026-01-01T00:00:00Z";

const entry = (publicId: string, type: string) => ({
    publicId,
    type,
    addedAt: AT,
});
const collection = (
    publicId: string,
    entries: ReturnType<typeof entry>[],
    type: "album" | "playlist" = "playlist"
) => ({
    table: "collections",
    key: publicId,
    value: {
        publicId,
        summary: { type, publicId, name: publicId, owner: { name: "Owner" } },
        entries,
    },
});
const media = (
    publicId: string,
    options: { type?: string; downloaded?: boolean; durationMs?: number } = {}
) => ({
    table: "media",
    key: publicId,
    value: {
        publicId,
        media: {
            type: options.type ?? "song",
            publicId,
            name: publicId,
            downloaded: options.downloaded ?? true,
            duration_ms: options.durationMs ?? 200_000,
            albumPublicId: null,
            artistPublicIds: [],
        },
    },
});
const bookmark = (
    publicId: string,
    mediaPublicId: string,
    timestamp: number,
    mode = "NOTHING",
    description: string | null = publicId,
    addedAt = AT
) => ({
    table: "bookmarks",
    key: publicId,
    value: { publicId, mediaPublicId, timestamp, description, mode, addedAt },
});
const library = (publicId: string, type: string) => ({
    table: "library",
    key: publicId,
    value: { publicId, type, addedAt: AT },
});
const like = (publicId: string, addedAt: string) => ({
    table: "likes",
    key: publicId,
    value: { publicId, addedAt },
});

function storeWith(ops: Array<{ table: string; key: string; value: unknown }>) {
    const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
    store.applyConfirmed(ops);
    return store;
}

const ids = (entries: Array<{ media: { publicId: string } }> | null) =>
    entries?.map((item) => item.media.publicId) ?? null;

describe("selectCollectionQueue", () => {
    it("expands nested lists in place, keeps repeats and skips stations", () => {
        const store = storeWith([
            collection("p1", [
                entry("s1", "song"),
                entry("a1", "album"),
                entry("r1", "radio"),
                entry("s1", "song"),
                entry("v1", "video"),
            ]),
            collection(
                "a1",
                [entry("s2", "song"), entry("s3", "song")],
                "album"
            ),
            media("s1"),
            media("s2"),
            media("s3"),
            media("v1", { type: "video" }),
            media("r1", { type: "station" }),
        ]);
        expect(ids(selectCollectionQueue(store, "p1"))).toEqual([
            "s1",
            "s2",
            "s3",
            "s1",
            "v1",
        ]);
    });

    it("skips a list that contains itself", () => {
        const store = storeWith([
            collection("p1", [entry("s1", "song"), entry("p2", "playlist")]),
            collection("p2", [entry("p1", "playlist"), entry("s2", "song")]),
            media("s1"),
            media("s2"),
        ]);
        expect(ids(selectCollectionQueue(store, "p1"))).toEqual(["s1", "s2"]);
    });

    it("is null while the list, a nested list or a media is not on the device", () => {
        const store = storeWith([
            collection("p1", [entry("s1", "song")]),
            collection("p2", [entry("a9", "album")]),
            collection("p3", [entry("s1", "song"), entry("s9", "song")]),
            media("s1"),
        ]);
        expect(selectCollectionQueue(store, "missing")).toBeNull();
        expect(selectCollectionQueue(store, "p2")).toBeNull();
        expect(selectCollectionQueue(store, "p3")).toBeNull();
        expect(ids(selectCollectionQueue(store, "p1"))).toEqual(["s1"]);
    });

    it("splits media into the sections their NOTHING bookmarks start", () => {
        const store = storeWith([
            collection("p1", [entry("s1", "song"), entry("s2", "song")]),
            media("s1", { durationMs: 100_000 }),
            media("s2"),
            bookmark("b1", "s1", 10),
            bookmark("b2", "s1", 30, "AUTOSKIP"),
            bookmark("b3", "s1", 50.0004),
            // Past the end of the media: labels nothing, splits nothing.
            bookmark("b4", "s1", 150),
            // Only non-NOTHING bookmarks: the media stays whole.
            bookmark("b5", "s2", 20, "AUTOSKIP"),
        ]);
        expect(selectCollectionQueue(store, "p1")).toEqual([
            expect.objectContaining({
                startTimeMs: 10_000,
                endTimeMs: 30_000,
                bookmarkName: "b1",
            }),
            expect.objectContaining({
                startTimeMs: 50_000,
                endTimeMs: null,
                bookmarkName: "b3",
            }),
            expect.objectContaining({
                startTimeMs: null,
                endTimeMs: null,
                bookmarkName: null,
            }),
        ]);
    });

    it("queues the picked media whole once and still splits the others", () => {
        const store = storeWith([
            collection("p1", [
                entry("s1", "song"),
                entry("s2", "song"),
                entry("s2", "song"),
            ]),
            media("s1"),
            media("s2"),
            bookmark("b1", "s1", 10),
            bookmark("b2", "s2", 20),
            bookmark("b3", "s2", 40),
        ]);
        const sections = (start?: string) =>
            selectCollectionQueue(store, "p1", start)?.map((item) => [
                item.media.publicId,
                item.startTimeMs,
            ]);
        expect(sections("s2")).toEqual([
            ["s1", 10_000],
            ["s2", null],
            ["s2", 20_000],
            ["s2", 40_000],
        ]);
        expect(sections()).toHaveLength(5);
    });

    it("labels a section with the oldest bookmark at its time", () => {
        const store = storeWith([
            collection("p1", [entry("s1", "song")]),
            media("s1"),
            bookmark(
                "new",
                "s1",
                5,
                "NOTHING",
                "Newer",
                "2026-02-01T00:00:00Z"
            ),
            bookmark("old", "s1", 5, "NOTHING", null, "2026-01-01T00:00:00Z"),
        ]);
        expect(selectCollectionQueue(store, "p1")).toEqual([
            expect.objectContaining({ startTimeMs: 5_000, bookmarkName: "" }),
        ]);
    });
});

describe("selectLikedQueue and selectMediaQueue", () => {
    it("queues liked songs and videos, most recently liked first", () => {
        const store = storeWith([
            media("s1"),
            media("s2"),
            media("r1", { type: "station" }),
            like("s1", "2026-01-01T00:00:00Z"),
            like("s2", "2026-03-01T00:00:00Z"),
            like("r1", "2026-04-01T00:00:00Z"),
        ]);
        expect(ids(selectLikedQueue(store))).toEqual(["s2", "s1"]);
    });

    it("queues media by id, or is null while one is missing", () => {
        const store = storeWith([media("s1"), media("s2")]);
        expect(ids(selectMediaQueue(store, ["s2", "s1"]))).toEqual([
            "s2",
            "s1",
        ]);
        expect(selectMediaQueue(store, ["s1", "s9"])).toBeNull();
    });
});

describe("selectLibraryPlayback", () => {
    it("plays downloaded songs, videos and list contents once each", () => {
        const store = storeWith([
            library("s1", "song"),
            library("s2", "song"),
            library("p1", "playlist"),
            collection("p1", [entry("s1", "song"), entry("s3", "song")]),
            media("s1"),
            media("s2", { downloaded: false }),
            media("s3"),
        ]);
        const playback = selectLibraryPlayback(store);
        expect(playback.hasItems).toBe(true);
        expect(playback.media.map((item) => item.publicId)).toEqual([
            "s1",
            "s3",
        ]);
    });

    it("tells an empty library from one with nothing downloaded", () => {
        expect(selectLibraryPlayback(storeWith([])).hasItems).toBe(false);
    });
});
