import { getRockIt } from "@/rockit/rockitRef";
import { isStation, type TPlayableMedia } from "@/models/types/media";
import { createAtom, type ReadonlyAtom } from "@/lib/store";

export class LibraryPlaybackManager {
    private readonly loading = createAtom(false);

    get loadingAtom(): ReadonlyAtom<boolean> {
        return this.loading.getReadonlyAtom();
    }

    /** Play or pause a library folder, with everything in its subfolders. */
    toggleFolder(publicId: string): void {
        const { queueManager, mediaPlayerManager } = getRockIt();
        const key = "folder:" + publicId;
        if (queueManager.currentListAtom.get() === key) {
            mediaPlayerManager.togglePlayPauseOrSetMedia();
            return;
        }
        void this.playAsync(key, publicId);
    }

    async playAsync(key = "library", folderPublicId?: string): Promise<void> {
        if (this.loading.get()) return;
        this.loading.set(true);
        const { http, notificationManager, queueManager, vocabularyManager } =
            getRockIt();
        const vocabulary = vocabularyManager.vocabulary;
        try {
            await queueManager.playShuffledSelectionAsync(
                key,
                async (isCurrent) => {
                    try {
                        const response = await http.getUserLibraryMedias();
                        if (!isCurrent()) return [];
                        if (!response.isOk()) {
                            notificationManager.notifyError(response.message);
                            return [];
                        }

                        const { songs, videos, albums, playlists, stations } =
                            response.result;
                        const folders = new Set<string>(
                            folderPublicId ? [folderPublicId] : []
                        );
                        for (const parent of folders)
                            for (const folder of response.result.folders)
                                if (folder.parentPublicId === parent)
                                    folders.add(folder.publicId);
                        const included = (entry: {
                            folderPublicId: string | null;
                        }) =>
                            !folderPublicId ||
                            (entry.folderPublicId !== null &&
                                folders.has(entry.folderPublicId));
                        const collections = [
                            ...new Set(
                                [...albums, ...playlists]
                                    .filter(included)
                                    .map(({ item }) => item.publicId)
                            ),
                        ];
                        const tracks = new Map<string, TPlayableMedia>();
                        const addPlayable = (item: TPlayableMedia) => {
                            if (
                                (isStation(item) || item.downloaded) &&
                                !tracks.has(item.publicId)
                            ) {
                                tracks.set(item.publicId, item);
                            }
                        };
                        const direct = [
                            ...songs,
                            ...videos,
                            ...(folderPublicId ? stations : []),
                        ].filter(included);
                        for (const { item } of direct) addPlayable(item);

                        let failed = false;
                        for (
                            let offset = 0;
                            offset < collections.length;
                            offset += 4
                        ) {
                            if (!isCurrent()) return [];
                            const results = await Promise.allSettled(
                                collections
                                    .slice(offset, offset + 4)
                                    .map((id) =>
                                        http.resolveCollectionQueue(id)
                                    )
                            );
                            if (!isCurrent()) return [];
                            for (const result of results) {
                                if (
                                    result.status === "fulfilled" &&
                                    result.value.isOk()
                                ) {
                                    for (const { media } of result.value.result
                                        .queue)
                                        addPlayable(media);
                                } else {
                                    failed = true;
                                }
                            }
                        }
                        if (failed)
                            notificationManager.notifyWarn(
                                vocabulary.ERROR_GETTING_QUEUE
                            );
                        else if (!tracks.size) {
                            const hasItems =
                                direct.length || collections.length;
                            notificationManager.notifyWarn(
                                hasItems
                                    ? vocabulary.MEDIA_NOT_DOWNLOADED
                                    : vocabulary.NO_SONGS
                            );
                        }
                        return [...tracks.values()];
                    } catch {
                        if (isCurrent())
                            notificationManager.notifyError(
                                vocabulary.ERROR_GETTING_QUEUE
                            );
                        return [];
                    }
                }
            );
        } finally {
            this.loading.set(false);
        }
    }
}
