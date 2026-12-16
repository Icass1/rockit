import type {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";

/** A library item with when the user saved it. */
export interface SyncLibraryEntry<T> {
    item: T;
    /** ISO 8601. */
    addedAt: string;
}

/** The user's library by kind, newest first, read from the synced rows. */
export interface SyncLibraryItems {
    albums: SyncLibraryEntry<BaseAlbumWithoutSongsResponse>[];
    playlists: SyncLibraryEntry<BasePlaylistWithoutMediasResponse>[];
    songs: SyncLibraryEntry<BaseSongWithAlbumResponse>[];
    videos: SyncLibraryEntry<BaseVideoResponse>[];
    stations: SyncLibraryEntry<BaseStationResponse>[];
}
