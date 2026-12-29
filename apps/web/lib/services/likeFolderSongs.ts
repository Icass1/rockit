import type { LibraryMediaSearchResponse } from "@/dto";
import { getCollectionSongIds, setCollectionSongsLiked } from "@rockit/shared";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

export async function likeFolderSongs(
    items: LibraryMediaSearchResponse["medias"]
): Promise<void> {
    const session = rockIt.userManager.sessionAtom.get();
    const current = () =>
        !!session && rockIt.userManager.sessionAtom.get() === session;
    const ids = new Set<string>();
    const collections: string[] = [];
    for (const item of items) {
        if (item.type === "song") ids.add(item.publicId);
        if (item.type === "album" || item.type === "playlist")
            collections.push(item.publicId);
    }
    const v = rockIt.vocabularyManager.vocabulary;
    try {
        let failed = false;
        for (let i = 0; i < collections.length; i += 4) {
            if (!current()) return;
            const results = await Promise.allSettled(
                collections
                    .slice(i, i + 4)
                    .map((id) => getCollectionSongIds(Http, id))
            );
            for (const result of results) {
                if (result.status === "fulfilled")
                    for (const id of result.value) ids.add(id);
                else failed = true;
            }
        }
        if (!current()) return;
        if (ids.size)
            await setCollectionSongsLiked(Http, [...ids], true, current);
        if (!current()) return;
        if (failed) rockIt.notificationManager.notifyWarn(v.ERROR_LIKING_MEDIA);
        else if (!ids.size)
            rockIt.notificationManager.notifyWarn(v.NO_MEDIA_FOUND);
        else rockIt.notificationManager.notifySuccess(v.COLLECTION_LIKE_ALL);
    } catch {
        if (current())
            rockIt.notificationManager.notifyError(v.ERROR_LIKING_MEDIA);
    } finally {
        if (current()) void rockIt.mediaManager.fetchLikedMedia();
    }
}
