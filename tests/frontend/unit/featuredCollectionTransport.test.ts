import { expect, it } from "vitest";
import { CollectionHttp } from "../../../packages/shared/src/http/collectionHttp";
import {
    getCollectionSongIds,
    setCollectionSongsLiked,
} from "../../../packages/shared/src/utils/collectionLikes";
import { copyFeaturedCollectionToPlaylist } from "../../../packages/shared/src/utils/copyFeaturedCollectionToPlaylist";
import { downloadCollectionOffline } from "../../../packages/shared/src/utils/downloadCollectionOffline";

const artist = {
    type: "artist",
    provider: "Fixture",
    publicId: "artist",
    url: "/artist/artist",
    providerUrl: "",
    name: "Artist",
    imageUrl: "",
    dominantColor: "",
};
const album = {
    type: "album",
    provider: "Fixture",
    publicId: "album",
    url: "/album/album",
    providerUrl: "",
    name: "Album",
    artists: [artist],
    releaseDate: "2026-01-01",
    imageUrl: "",
    dominantColor: "",
    undownloadedCount: 0,
};
const song = {
    type: "song",
    provider: "Fixture",
    publicId: "song",
    providerUrl: "",
    name: "Song",
    artists: [artist],
    album,
    audioUrl: "https://fixture/song",
    downloaded: true,
    imageUrl: "",
    dominantColor: "",
    duration_ms: 1000,
    discNumber: 1,
    trackNumber: 1,
    explicit: false,
    explicitSource: null,
};
const playlist = {
    type: "playlist",
    provider: "RockIt!",
    publicId: "recent-mix",
    url: "/playlist/recent-mix",
    providerUrl: "",
    name: "Recent Mix",
    description: null,
    contributors: [],
    owner: artist,
    imageUrl: "",
    medias: [{ item: song, expanded: false, addedAt: "2026-11-16T00:00:00Z" }],
    total: 1,
    hasMore: false,
};
class Client extends CollectionHttp {
    protected static override async baseApiFetchAsync(
        path: string
    ): Promise<Response> {
        if (path !== "/featured/recent-mix")
            throw new Error(
                `Virtual ID queried as a database collection: ${path}`
            );
        return new Response(JSON.stringify(playlist));
    }
}
it("uses the featured endpoint for bulk likes and readonly queue resolution", async () => {
    expect(await getCollectionSongIds(Client, "recent-mix")).toEqual(["song"]);
    expect(await getCollectionSongIds(Client, "featured:recent-mix")).toEqual([
        "song",
    ]);
    const queue = await Client.resolveCollectionQueue("recent-mix");
    expect(queue.isOk()).toBe(true);
    if (queue.isOk())
        expect(queue.result.queue.map((entry) => entry.media.publicId)).toEqual(
            ["song"]
        );
});
it("downloads featured contents and searches without database UUID requests", async () => {
    const saved: string[] = [];
    expect(
        await downloadCollectionOffline(Client, "recent-mix", {
            isCurrent: () => true,
            save: async (media) => {
                saved.push(media.publicId);
            },
        })
    ).toBe(1);
    expect(saved).toEqual(["song"]);
    const page = await Client.getCollectionItems(
        "recent-mix",
        0,
        100,
        "absent"
    );
    expect(page.isOk()).toBe(true);
    if (page.isOk()) expect(page.result.items).toEqual([]);
});

it("copies missing featured tracks in order and resumes without duplicates after an error", async () => {
    const entries = ["song", "second", "third"].map((publicId) => ({
        ...playlist.medias[0],
        item: { ...song, publicId },
    }));
    const saved = new Set(["song"]);
    const writes: string[] = [];
    let rejectThird = true;
    class CopyClient extends CollectionHttp {
        protected static override async baseApiFetchAsync(
            path: string,
            options?: RequestInit
        ): Promise<Response> {
            if (path === "/featured/recent-mix")
                return Response.json({ ...playlist, medias: entries });
            if (path.startsWith("/media/collection/destination/items?")) {
                const items = entries.filter(({ item }) =>
                    saved.has(item.publicId)
                );
                return Response.json({
                    collection: { ...playlist, publicId: "destination" },
                    items,
                    offset: 0,
                    limit: 100,
                    total: items.length,
                    hasMore: false,
                });
            }
            if (path === "/default/playlist/destination/media") {
                const { mediaPublicId } = JSON.parse(String(options?.body));
                writes.push(mediaPublicId);
                if (mediaPublicId === "third" && rejectThird)
                    return Response.json(
                        { detail: "Write failed" },
                        { status: 500 }
                    );
                saved.add(mediaPublicId);
                return Response.json({});
            }
            throw new Error(`Unexpected request: ${path}`);
        }
    }
    const copy = () =>
        copyFeaturedCollectionToPlaylist(
            CopyClient,
            "recent-mix",
            "destination",
            () => true
        );
    await expect(copy()).rejects.toThrow();
    expect([...saved]).toEqual(["song", "second"]);
    rejectThird = false;
    await expect(copy()).resolves.toBe("song");
    expect(writes).toEqual(["second", "third", "third"]);
    expect([...saved]).toEqual(["song", "second", "third"]);
});

it("likes catalog songs without requesting their playback metadata", async () => {
    const written: string[][] = [];
    const removed: string[] = [];
    class CatalogClient extends CollectionHttp {
        protected static override async baseApiFetchAsync(
            path: string,
            options?: RequestInit
        ): Promise<Response> {
            if (path === "/media/collection/album/song-ids")
                return Response.json({ songIds: ["downloaded", "pending"] });
            if (path === "/user/liked-media")
                return Response.json({ media: ["downloaded"] });
            if (path === "/user/like/media" && options?.method === "POST") {
                written.push(JSON.parse(String(options.body)).publicIds);
                return Response.json({});
            }
            if (
                path.startsWith("/user/like/media/") &&
                options?.method === "DELETE"
            ) {
                removed.push(path.split("/").at(-1)!);
                return Response.json({});
            }
            throw new Error(`Unexpected request: ${path}`);
        }
    }
    const ids = await getCollectionSongIds(CatalogClient, "album");
    await setCollectionSongsLiked(CatalogClient, ids, true, () => true);
    await setCollectionSongsLiked(CatalogClient, ids, false, () => true);
    expect(written).toEqual([["pending"]]);
    expect(removed).toEqual(["downloaded"]);
});
