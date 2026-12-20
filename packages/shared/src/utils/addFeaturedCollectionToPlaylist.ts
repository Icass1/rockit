import type { BaseHttp } from "@/http/baseHttp";
import {
    playlistCommands,
    type SyncMutator,
} from "@/lib/sync/domain/commands/playlistCommands";

/**
 * Adds a featured collection's media to a playlist, in order. The server
 * resolves the collection; each media is then written through the sync
 * engine, which skips the ones the playlist already holds. Returns the first
 * media's public id, or undefined when the session changed meanwhile.
 */
export async function addFeaturedCollectionToPlaylist(
    http: Pick<typeof BaseHttp, "resolveCollectionQueue">,
    client: SyncMutator,
    sourceId: string,
    destinationId: string,
    isCurrent: () => boolean
): Promise<string | undefined> {
    const source = await http.resolveCollectionQueue(sourceId);
    if (!isCurrent()) return;
    if (!source.isOk()) throw new Error(source.message);
    const media = [
        ...new Map(
            source.result.queue.map((entry) => [
                entry.media.publicId,
                entry.media,
            ])
        ).values(),
    ];
    if (!media.length) throw new Error("Empty featured collection");
    for (const { publicId, type } of media)
        playlistCommands.addMedia(client, destinationId, publicId, type);
    return media[0].publicId;
}
