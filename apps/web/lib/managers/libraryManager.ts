import {
    EEvent,
    EWebSocketMessage,
    isSearchResult,
    TMediaWithSearch,
    type MediaTypeName,
} from "@rockit/shared";
import { libraryCommands } from "@rockit/shared/lib/sync/domain/commands/libraryCommands";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { onNextServerChange, type SyncWriter } from "@/lib/sync/syncWriter";

export class LibraryManager {
    static #instance: LibraryManager;

    private _init: boolean;

    constructor() {
        this._init = false;

        if (LibraryManager.#instance) {
            return LibraryManager.#instance;
        }

        LibraryManager.#instance = this;
        return LibraryManager.#instance;
    }

    init(): void {
        if (this._init) return;
        this._init = true;

        rockIt.webSocketManager.onMessage(
            EWebSocketMessage.LibraryMediaAdded,
            (data): void => this.libraryMediaAddedHandler(data.publicId)
        );
    }

    /**
     * Saves a media to the library. A provider search result is first added
     * to Rockit through REST (server work); anything Rockit already has is
     * saved through the sync engine at once.
     */
    async addMediaToLibrary(
        client: SyncWriter,
        media: TMediaWithSearch
    ): Promise<void> {
        if (
            isSearchResult(media) &&
            (media.type !== "album" || !media.publicId)
        ) {
            const searchItem = media;
            rockIt.notificationManager.notifyInfo(
                rockIt.vocabularyManager.vocabulary.ADDING_MEDIA_TO_LIBRARY
            );
            const res = await Http.addFromUrlAsync({
                url: searchItem.providerUrl,
                addToPlaylist: false,
                addToLibrary: true,
                playlistPublicId: null,
            });

            if (!res.isOk()) {
                rockIt.notificationManager.notifyError(res.message);
            } else {
                rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToLibrary, {
                    publicId: res.result.data.publicId,
                });
                rockIt.notificationManager.notifySuccess(
                    `"${searchItem.name}" ${rockIt.vocabularyManager.vocabulary.ADDED_TO_LIBRARY}`
                );
            }
        } else if (media.publicId && media.type !== "artist") {
            this.saveToLibrary(client, {
                publicId: media.publicId,
                type: media.type,
            });
            rockIt.notificationManager.notifySuccess(
                `"${media.name}" ${rockIt.vocabularyManager.vocabulary.ADDED_TO_LIBRARY}`
            );
        }
    }

    /** Saves a media Rockit already has, through the sync engine. */
    saveToLibrary(
        client: SyncWriter,
        media: { publicId: string; type?: MediaTypeName | "station" }
    ): void {
        libraryCommands.add(client, media);
        // Views still read from REST refetch once the server has the row.
        onNextServerChange(client, SYNC_TABLES.library, () =>
            rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToLibrary, {
                publicId: media.publicId,
            })
        );
    }

    async addUrlToLibraryAsync(url: string): Promise<void> {
        rockIt.notificationManager.notifyInfo(
            rockIt.vocabularyManager.vocabulary.ADDING_MEDIA_TO_LIBRARY
        );
        try {
            const res = await Http.addFromUrlAsync({
                url,
                addToPlaylist: false,
                addToLibrary: true,
                playlistPublicId: null,
            });
            if (!res.isOk()) {
                rockIt.notificationManager.notifyError(res.message);
                return;
            }
            rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToLibrary, {
                publicId: res.result.data.publicId,
            });
            rockIt.notificationManager.notifySuccess(
                `"${res.result.data.name}" ${rockIt.vocabularyManager.vocabulary.ADDED_TO_LIBRARY}`
            );
        } catch {
            rockIt.notificationManager.notifyError(
                rockIt.vocabularyManager.vocabulary.LIBRARY_DROP_ERROR
            );
        }
    }

    /** Takes a media out of the library, through the sync engine. */
    removeFromLibrary(client: SyncWriter, mediaPublicId: string): void {
        libraryCommands.remove(client, mediaPublicId);
        onNextServerChange(client, SYNC_TABLES.library, () =>
            rockIt.eventManager.dispatchEvent(EEvent.MediaRemovedFromLibrary, {
                publicId: mediaPublicId,
            })
        );
    }

    private libraryMediaAddedHandler(publicId: string): void {
        rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToLibrary, {
            publicId: publicId,
        });
    }
}
