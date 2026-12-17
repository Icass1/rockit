import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import {
    selectCollectionLikes,
    selectIsLiked,
    selectLikedMedia,
} from "../../../packages/shared/src/lib/sync/domain/selectors/likeSelectors";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";

const like = (publicId: string, addedAt: string) => ({
    table: "likes",
    key: publicId,
    value: { publicId, addedAt },
});
const media = (publicId: string) => ({
    table: "media",
    key: publicId,
    value: {
        publicId,
        media: {
            type: "song",
            publicId,
            name: publicId,
            albumPublicId: null,
            artistPublicIds: [],
        },
    },
});
const album = (entries: Array<[string, string]>) => ({
    table: "collections",
    key: "a1",
    value: {
        publicId: "a1",
        summary: { type: "album", publicId: "a1", name: "a1" },
        entries: entries.map(([publicId, type]) => ({
            publicId,
            type,
            addedAt: "2026-01-01T00:00:00Z",
        })),
    },
});

describe("like selectors", () => {
    it("lists liked media most recent first, skipping rows not here yet", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed([
            like("s1", "2026-01-01T00:00:00Z"),
            like("s2", "2026-03-01T00:00:00Z"),
            like("s3", "2026-02-01T00:00:00Z"),
            media("s1"),
            media("s2"),
        ]);
        expect(selectLikedMedia(store).map((m) => m.publicId)).toEqual([
            "s2",
            "s1",
        ]);
        expect(selectIsLiked(store, "s3")).toBe(true);
        expect(selectIsLiked(store, "s4")).toBe(false);
    });

    it("tells how much of a collection is liked, songs only", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        expect(selectCollectionLikes(store, "a1")).toBeNull();
        store.applyConfirmed([
            album([
                ["s1", "song"],
                ["s2", "song"],
                ["p1", "playlist"],
            ]),
            like("s1", "2026-01-01T00:00:00Z"),
        ]);
        expect(selectCollectionLikes(store, "a1")).toEqual({
            ids: ["s1", "s2"],
            allLiked: false,
            anyLiked: true,
        });
        store.applyConfirmed([like("s2", "2026-01-02T00:00:00Z")]);
        expect(selectCollectionLikes(store, "a1")?.allLiked).toBe(true);
    });
});
