import type { BaseHttp } from "@/http/baseHttp";
import { isFeaturedCollectionId } from "@/http/collectionHttp";

/** Favorites need catalog identities, independent of file or playback availability. */
export async function getCollectionSongIds(
    http: typeof BaseHttp,
    publicId: string
): Promise<string[]> {
    const id = publicId.replace(/^featured:/, "");
    if (isFeaturedCollectionId(id)) {
        const response = await http.getCollectionItems(
            id,
            0,
            Number.MAX_SAFE_INTEGER
        );
        if (!response.isOk()) throw new Error(response.message);
        return [
            ...new Set(
                response.result.items.flatMap(({ item }) =>
                    item.type === "song" && item.publicId ? [item.publicId] : []
                )
            ),
        ];
    }
    const response = await http.getCollectionSongIds(id);
    if (!response.isOk()) throw new Error(response.message);
    return response.result.songIds;
}

/** Add only missing favorites; remove existing ones through the DELETE endpoint. */
export async function setCollectionSongsLiked(
    http: typeof BaseHttp,
    songs: string[],
    liked: boolean,
    isCurrent: () => boolean
): Promise<void> {
    const response = await http.getLikedMedia();
    if (!response.isOk()) throw new Error(response.message);
    const existing = new Set(response.result.media);
    const changed = songs.filter((id) => existing.has(id) !== liked);
    for (let offset = 0; offset < changed.length; offset += liked ? 100 : 4) {
        if (!isCurrent()) throw new Error("Obsolete collection action");
        const batch = changed.slice(offset, offset + (liked ? 100 : 4));
        const results = liked
            ? [await http.likeMediaAsync({ publicIds: batch })]
            : await Promise.all(batch.map((id) => http.unlikeMedia(id)));
        const failed = results.find(
            (result) => !result.isOk() && (liked || result.code !== 404)
        );
        if (failed) throw new Error(failed.message);
    }
}
