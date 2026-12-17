import {
    BaseQueueManager,
    downloadCollectionOffline,
    getRockIt,
    isQueueable,
    isSong,
    type TPlayableMedia,
} from "@rockit/shared";
import type { SyncQueueEntry } from "@rockit/shared/models/interfaces/syncQueue";
import { Http } from "@/lib/http";
import { mediaStorage } from "@/lib/storage/mediaStorage";
import { syncManager } from "@/lib/syncManager";

export class QueueManager extends BaseQueueManager {
    private offlineRequest = 0;
    override stop(): void {
        this.offlineRequest++;
        super.stop();
    }
    override async playCollection(
        publicId: string,
        startPublicId?: string,
        preview?: TPlayableMedia
    ): Promise<void> {
        const request = ++this.offlineRequest;
        const rockIt = getRockIt();
        if (syncManager.isOnline())
            return super.playCollection(publicId, startPublicId, preview);
        const session = rockIt.userManager.sessionAtom.get();
        const isCurrent = (): boolean =>
            request === this.offlineRequest &&
            rockIt.userManager.sessionAtom.get() === session;
        // The device's copy names the list's songs, bookmark sections
        // included, without the network; only a list it does not hold walks
        // the pages saved with its download instead.
        let entries: SyncQueueEntry[] | null = this.localListQueue(publicId);
        if (!entries) {
            const songs: TPlayableMedia[] = [];
            try {
                await downloadCollectionOffline(Http, publicId, {
                    isCurrent,
                    save: async (song) => {
                        songs.push(song);
                    },
                });
            } catch {
                if (
                    preview &&
                    !songs.some((song) => song.publicId === preview.publicId)
                )
                    songs.push(preview);
            }
            entries = songs.filter(isQueueable).map((media) => ({
                media,
                startTimeMs: null,
                endTimeMs: null,
                bookmarkName: null,
            }));
        }
        const saved = await Promise.all(
            entries.map((entry) =>
                isSong(entry.media)
                    ? mediaStorage.hasMedia(entry.media.publicId)
                    : Promise.resolve(false)
            )
        );
        if (!isCurrent()) return;
        const playable = entries.filter((_, index) => saved[index]);
        if (
            !playable.length ||
            !this.startLocalQueue(playable, publicId, startPublicId)
        )
            rockIt.notificationManager.notifyError(
                rockIt.vocabularyManager.vocabulary.NO_OFFLINE_MEDIA
            );
    }
}
