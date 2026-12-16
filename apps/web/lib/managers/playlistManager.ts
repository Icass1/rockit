import {
    BasePlaylistWithoutMediasResponse,
    BaseSearchResultsItem,
    BaseSongWithAlbumResponse,
    EEvent,
    EWebSocketMessage,
    type MediaAddedToPlaylistMessage,
    type MediaRemovedFromPlaylistMessage,
    type MediaTypeName,
    type PlaylistCreatedMessage,
} from "@rockit/shared";
import { playlistCommands } from "@rockit/shared/lib/sync/domain/commands/playlistCommands";
import { isSyncPlaylistOwner } from "@rockit/shared/lib/sync/domain/selectors/playlistSelectors";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import type { LibraryDragMedia } from "@/models/interfaces/libraryDragDrop";
import { Http } from "@/lib/http";
import {
    addSongPlaylistRef,
    offlineStatusMap,
    removeSongPlaylistRef,
} from "@/lib/offline/store";
import { rockIt } from "@/lib/rockit/rockIt";
import { onNextServerChange, type SyncWriter } from "@/lib/sync/syncWriter";

/** A media a playlist can hold, as the UI knows it. */
type PlaylistEntryMedia = {
    publicId: string;
    type: MediaTypeName | "station";
};

export class PlaylistManager {
    private _init = false;

    /**
     * Relays playlist messages that REST writes from other clients still send
     * as events. The playlists themselves come from the sync engine
     * (``useLibraryPlaylists``, ``useCollection``), and so do this client's
     * writes (``playlistCommands``).
     */
    async init(): Promise<void> {
        if (this._init) return;
        this._init = true;

        rockIt.webSocketManager.onMessage(
            EWebSocketMessage.PlaylistCreated,
            this.handlePlaylistCreated
        );
        rockIt.webSocketManager.onMessage(
            EWebSocketMessage.MediaAddedToPlaylist,
            this.handleMediaAddedToPlaylist
        );
        rockIt.webSocketManager.onMessage(
            EWebSocketMessage.MediaRemovedFromPlaylist,
            this.handleMediaRemovedFromPlaylist
        );
    }

    private handlePlaylistCreated = async (
        data: PlaylistCreatedMessage
    ): Promise<void> => {
        rockIt.eventManager.dispatchEvent(EEvent.PlaylistCreated, {
            publicId: data.publicId,
        });
    };

    private handleMediaAddedToPlaylist = async (
        data: MediaAddedToPlaylistMessage
    ): Promise<void> => {
        rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToPlaylist, {
            publicId: data.publicId,
            playlistPublicId: data.playlistPublicId,
            position: data.position,
        });
    };

    private handleMediaRemovedFromPlaylist = async (
        data: MediaRemovedFromPlaylistMessage
    ): Promise<void> => {
        rockIt.eventManager.dispatchEvent(EEvent.MediaRemovedFromPlaylist, {
            publicId: data.publicId,
            playlistPublicId: data.playlistPublicId,
        });
    };

    async changePlaylistImage(publicId: string, file?: File): Promise<boolean> {
        const vocabulary = rockIt.vocabularyManager.vocabulary;
        if (
            file &&
            (!file.size ||
                file.size > 5 * 1024 * 1024 ||
                !["image/jpeg", "image/png", "image/webp"].includes(file.type))
        ) {
            rockIt.notificationManager.notifyError(
                vocabulary.PLAYLIST_IMAGE_INVALID
            );
            return false;
        }
        try {
            const result = file
                ? await Http.uploadPlaylistImageAsync(publicId, file, file.name)
                : await Http.generatePlaylistImageAsync(publicId);
            if (result.isNotOk()) {
                rockIt.notificationManager.notifyError(
                    vocabulary.PLAYLIST_IMAGE_ERROR
                );
                return false;
            }
            rockIt.notificationManager.notifySuccess(
                vocabulary.PLAYLIST_IMAGE_SAVED
            );
            return true;
        } catch {
            rockIt.notificationManager.notifyError(
                vocabulary.PLAYLIST_IMAGE_ERROR
            );
            return false;
        }
    }

    async playPlaylist(
        _songs: BaseSongWithAlbumResponse[],
        listPublicId: string,
        startSongPublicId?: string
    ): Promise<void> {
        await rockIt.queueManager.playCollection(
            listPublicId,
            startSongPublicId
        );
    }

    /**
     * Appends a media through the sync engine. Songs saved offline record the
     * playlist at once, like the entry itself; a rejection is reported by the
     * sync rejection toast.
     */
    addMedia(
        client: SyncWriter,
        playlistPublicId: string,
        media: PlaylistEntryMedia
    ): void {
        playlistCommands.addMedia(
            client,
            playlistPublicId,
            media.publicId,
            media.type
        );
        if (
            media.type === "song" &&
            (offlineStatusMap.get()[media.publicId] ?? "idle") === "downloaded"
        ) {
            void addSongPlaylistRef(media.publicId, playlistPublicId).catch(
                () => {}
            );
        }
        // Views still read from REST refetch once the server has the entry.
        onNextServerChange(client, SYNC_TABLES.collections, () =>
            rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToPlaylist, {
                publicId: media.publicId,
                playlistPublicId,
                position: -1,
            })
        );
    }

    /** Removes every entry of a media through the sync engine. */
    removeMedia(
        client: SyncWriter,
        playlistPublicId: string,
        mediaPublicId: string
    ): void {
        playlistCommands.removeMedia(client, playlistPublicId, mediaPublicId);
        if (
            (offlineStatusMap.get()[mediaPublicId] ?? "idle") === "downloaded"
        ) {
            void removeSongPlaylistRef(mediaPublicId, playlistPublicId).catch(
                () => {}
            );
        }
        onNextServerChange(client, SYNC_TABLES.collections, () =>
            rockIt.eventManager.dispatchEvent(EEvent.MediaRemovedFromPlaylist, {
                publicId: mediaPublicId,
                playlistPublicId,
            })
        );
    }

    /**
     * Adds a dragged library song or album to a playlist the viewer owns,
     * checked against the synced playlists, never a display name. Returns
     * whether the drop was accepted.
     */
    dropLibraryMedia(
        client: SyncWriter,
        viewerPublicId: string,
        playlists: readonly BasePlaylistWithoutMediasResponse[],
        media: LibraryDragMedia,
        playlistPublicId: string
    ): boolean {
        const vocabulary = rockIt.vocabularyManager.vocabulary;
        const target = playlists.find(
            (item) =>
                item.publicId === playlistPublicId &&
                isSyncPlaylistOwner(item, viewerPublicId)
        );
        if (!target) {
            rockIt.notificationManager.notifyError(
                vocabulary.LIBRARY_DROP_OWNER_ONLY
            );
            return false;
        }
        this.addMedia(client, target.publicId, media);
        rockIt.notificationManager.notifySuccess(
            vocabulary.LIBRARY_DROP_SUCCESS.replace(
                "{media}",
                media.name
            ).replace("{playlist}", target.name)
        );
        return true;
    }

    async addUrlToPlaylistAsync(
        url: string,
        playlistPublicId: string
    ): Promise<void> {
        const mediaRes = await Http.addFromUrlAsync({
            url,
            addToPlaylist: true,
            addToLibrary: false,
            playlistPublicId: playlistPublicId,
        });

        if (!mediaRes.isOk()) {
            rockIt.notificationManager.notifyError("Failed to add media.");
            console.error(
                "Error adding media to playlist",
                mediaRes.message,
                mediaRes.detail
            );
            return;
        }
        if (mediaRes.isOk()) {
            rockIt.notificationManager.notifySuccess(
                `"${mediaRes.result.data.name}" ${rockIt.vocabularyManager.vocabulary.ADDED_TO_PLAYLIST}`
            );
        }
    }

    async addUrlToPlaylistAndDownloadAsync(
        searchItem: BaseSearchResultsItem,
        playlistPublicId: string
    ): Promise<void> {
        const result = await Http.startDownloadFromUrl({
            url: searchItem.providerUrl,
            addToPlaylist: true,
            addToLibrary: false,
            playlistPublicId: playlistPublicId,
        });

        if (!result.isOk()) {
            rockIt.notificationManager.notifyError(
                rockIt.vocabularyManager.vocabulary
                    .FAILED_TO_ADD_MEDIA_TO_PLAYLIST
            );
            console.error(
                "Error adding media to playlist",
                result.message,
                result.detail
            );
            return;
        }

        rockIt.notificationManager.notifySuccess(
            `"${result.result.data.name}" ${rockIt.vocabularyManager.vocabulary.ADDED_TO_PLAYLIST}`
        );
    }
}
