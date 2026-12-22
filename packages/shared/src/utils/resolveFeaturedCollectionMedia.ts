import type { MediaTypeName } from "@/dto";
import type { BaseHttp } from "@/http/baseHttp";

/**
 * A featured collection's media in order, once each, as the server resolves
 * it. Adding them to a playlist goes through the sync engine, which skips
 * the ones the playlist already holds.
 */
export async function resolveFeaturedCollectionMedia(
    http: Pick<typeof BaseHttp, "resolveCollectionQueue">,
    publicId: string
): Promise<{ publicId: string; type: MediaTypeName | "station" }[]> {
    const source = await http.resolveCollectionQueue(publicId);
    if (!source.isOk()) throw new Error(source.message);
    const media = [
        ...new Map(
            source.result.queue.map(({ media }) => [
                media.publicId,
                { publicId: media.publicId, type: media.type },
            ])
        ).values(),
    ];
    if (!media.length) throw new Error("Empty featured collection");
    return media;
}
