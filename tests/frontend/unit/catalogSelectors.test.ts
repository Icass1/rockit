import { describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import {
    selectAlbum,
    selectPlayable,
} from "../../../packages/shared/src/lib/sync/domain/selectors/catalogSelectors";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";
import { syncRowsOfPlayable } from "../fixtures/syncCatalogRows";

const artist = (publicId: string, name: string) => ({
    type: "artist" as const,
    genre: null,
    provider: "rockit",
    publicId,
    url: `/artist/${publicId}`,
    providerUrl: "",
    name,
    imageUrl: "",
    dominantColor: "",
});

const album = (
    publicId: string,
    name: string,
    artists = [artist("ar1", "Joy")]
) => ({
    type: "album" as const,
    genre: null,
    provider: "rockit",
    publicId,
    url: `/album/${publicId}`,
    providerUrl: "",
    name,
    artists,
    releaseDate: "1980",
    imageUrl: "",
    dominantColor: "",
    undownloadedCount: 0,
});

const song = (
    publicId: string,
    albumOf = album("al1", "Closer"),
    artists = [artist("ar1", "Joy")]
) => ({
    type: "song" as const,
    explicit: null,
    explicitSource: null,
    genre: null,
    provider: "rockit",
    publicId,
    providerUrl: "",
    name: `Song ${publicId}`,
    artists,
    audioUrl: null,
    downloaded: false,
    imageUrl: "",
    dominantColor: "",
    duration_ms: 1000,
    discNumber: 1,
    trackNumber: 1,
    loudness: null,
    album: albumOf,
});

function storeWith(...media: Parameters<typeof syncRowsOfPlayable>[0][]) {
    const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
    store.applyConfirmed(media.flatMap(syncRowsOfPlayable));
    return store;
}

describe("selectPlayable", () => {
    it("rebuilds a song with its album and artists as the API sends it", () => {
        const whole = song("s1");
        const store = storeWith(whole);
        expect(selectPlayable(store, "s1")).toEqual(whole);
        expect(selectAlbum(store, "al1")).toEqual(whole.album);
    });

    it("keeps one album row for every song of the album", () => {
        const store = storeWith(song("s1"), song("s2"));
        expect(store.list("albums")).toHaveLength(1);
        expect(store.list("artists")).toHaveLength(1);
        expect(selectPlayable(store, "s1")).toMatchObject({ type: "song" });
        const first = selectPlayable(store, "s1");
        const second = selectPlayable(store, "s2");
        if (first?.type !== "song" || second?.type !== "song")
            throw new Error("expected songs");
        expect(first.album).toBe(second.album);
    });

    it("returns the same object until a row it points at changes", () => {
        const store = storeWith(song("s1"), song("s2", album("al2", "Still")));
        const before = selectPlayable(store, "s1");
        const other = selectPlayable(store, "s2");
        expect(selectPlayable(store, "s1")).toBe(before);

        store.applyConfirmed(
            syncRowsOfPlayable(
                song("s1", album("al1", "Closer (Remaster)"))
            ).filter((op) => op.table === "albums")
        );
        const after = selectPlayable(store, "s1");
        expect(after).not.toBe(before);
        expect(after).toMatchObject({ album: { name: "Closer (Remaster)" } });
        expect(selectPlayable(store, "s2")).toBe(other);
    });

    it("re-runs a query when the album or an artist of a song it read changes", () => {
        const store = storeWith(song("s1"));
        const { reads } = store.track((reader) => selectPlayable(reader, "s1"));
        expect(reads.rows.get("albums")).toEqual(new Set(["al1"]));
        expect(reads.rows.get("artists")).toEqual(new Set(["ar1"]));
    });

    it("is null while the song's album row has not arrived", () => {
        const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
        store.applyConfirmed(
            syncRowsOfPlayable(song("s1")).filter((op) => op.table !== "albums")
        );
        expect(selectPlayable(store, "s1")).toBeNull();
        expect(selectPlayable(store, "missing")).toBeNull();
    });

    it("gives a song without an album the empty album the API sends", () => {
        const whole = song("s1", {
            ...album("", ""),
            artists: [],
            releaseDate: "",
        });
        const store = storeWith(whole);
        expect(store.list("albums")).toHaveLength(0);
        expect(selectPlayable(store, "s1")).toMatchObject({
            album: { publicId: "", name: "", artists: [] },
        });
    });

    it("rebuilds a video's artists and returns stations as stored", () => {
        const video = {
            type: "video" as const,
            genre: null,
            provider: "youtube",
            publicId: "v1",
            providerUrl: "",
            name: "Video",
            videoUrl: null,
            audioUrl: null,
            imageUrl: "",
            dominantColor: "",
            duration_ms: null,
            artists: [artist("ar2", "New Order")],
            downloaded: false,
            loudness: null,
        };
        const station = {
            type: "station" as const,
            provider: "radio",
            publicId: "r1",
            providerUrl: "",
            name: "Radio",
            imageUrl: "",
            streamUrl: null,
            country: null,
            countryCode: null,
            codec: null,
            bitrate: null,
            tags: null,
            homepage: null,
            geoLat: null,
            geoLong: null,
        };
        const store = storeWith(video, station);
        expect(selectPlayable(store, "v1")).toEqual(video);
        expect(selectPlayable(store, "r1")).toEqual(station);
    });
});
