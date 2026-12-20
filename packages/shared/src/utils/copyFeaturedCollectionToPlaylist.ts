import type { BaseHttp } from "@/http/baseHttp";

const pendingDestinations = new Set<string>();

export async function copyFeaturedCollectionToPlaylist(
    http: typeof BaseHttp,
    sourceId: string,
    destinationId: string,
    isCurrent: () => boolean
): Promise<string | undefined> {
    if (!isCurrent() || pendingDestinations.has(destinationId)) return;
    pendingDestinations.add(destinationId);
    try {
        const source = await http.resolveCollectionQueue(sourceId);
        if (!isCurrent()) return;
        if (!source.isOk()) throw new Error(source.message);

        const ids = source.result.queue.map(({ media }) => media.publicId);
        if (!ids.length) throw new Error("Empty featured collection");
        const missing = new Set(ids);

        // A retry can continue after a partial copy without duplicating entries.
        for (let offset = 0; missing.size > 0;) {
            const page = await http.getCollectionItems(
                destinationId,
                offset,
                100
            );
            if (!isCurrent()) return;
            if (!page.isOk()) throw new Error(page.message);
            for (const { item } of page.result.items)
                missing.delete(item.publicId);
            if (!page.result.hasMore) break;
            offset += page.result.limit;
        }

        for (const mediaPublicId of missing) {
            const added = await http.addMediaToPlaylistAsync(destinationId, {
                mediaPublicId,
            });
            if (!isCurrent()) return;
            if (!added.isOk()) throw new Error(added.message);
        }
        return ids[0];
    } finally {
        pendingDestinations.delete(destinationId);
    }
}
