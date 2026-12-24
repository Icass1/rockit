import type { SharedMediasResponse } from "@/dto";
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

    /** Play the whole library, or one folder with everything inside it. */
    async playAsync(key = "library", folderPublicId?: string): Promise<void> {
        await this.shuffleAsync(key, async () => {
            const { http, notificationManager } = getRockIt();
            const response = await http.getUserLibraryMedias();
            if (!response.isOk()) {
                notificationManager.notifyError(response.message);
                return undefined;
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
            const included = (entry: { folderPublicId: string | null }) =>
                !folderPublicId ||
                (entry.folderPublicId !== null &&
                    folders.has(entry.folderPublicId));
            return {
                playable: [
                    ...songs,
                    ...videos,
                    ...(folderPublicId ? stations : []),
                ]
                    .filter(included)
                    .map(({ item }) => item),
                collections: [...albums, ...playlists]
                    .filter(included)
                    .map(({ item }) => item.publicId),
            };
        });
    }

    /** Play the given media, with what is inside its albums and playlists. */
    async playMediasAsync(
        key: string,
        medias: readonly SharedMediasResponse["medias"][number][]
    ): Promise<void> {
        const playable: TPlayableMedia[] = [];
        const collections: string[] = [];
        for (const media of medias)
            if (media.type === "album" || media.type === "playlist")
                collections.push(media.publicId);
            else if (media.type !== "artist") playable.push(media);
        // A station never ends, so it only plays when there is nothing else.
        const ending = playable.filter((media) => !isStation(media));
        await this.shuffleAsync(key, async () => ({
            playable: ending.length || collections.length ? ending : playable,
            collections,
        }));
    }

    private async shuffleAsync(
        key: string,
        load: () => Promise<
            { playable: TPlayableMedia[]; collections: string[] } | undefined
        >
    ): Promise<void> {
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
                        const selection = await load();
                        if (!selection || !isCurrent()) return [];
                        const { playable } = selection;
                        const collections = [...new Set(selection.collections)];
                        const tracks = new Map<string, TPlayableMedia>();
                        const addPlayable = (item: TPlayableMedia) => {
                            if (
                                (isStation(item) || item.downloaded) &&
                                !tracks.has(item.publicId)
                            ) {
                                tracks.set(item.publicId, item);
                            }
                        };
                        for (const item of playable) addPlayable(item);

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
                                playable.length || collections.length;
                            notificationManager.notifyWarn(
                                hasItems
                                    ? vocabulary.MEDIA_NOT_DOWNLOADED
                                    : vocabulary.NO_MEDIA_FOUND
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
