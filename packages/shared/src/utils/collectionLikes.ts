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
