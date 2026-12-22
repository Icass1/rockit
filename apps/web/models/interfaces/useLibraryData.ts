import {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";
import { EFilterMode } from "@/models/enums/filterMode";
import type { SyncLibraryItems } from "@/models/interfaces/syncLibrary";

export interface IUseLibraryDataProps {
    filterMode: EFilterMode;
    searchQuery: string;
    /** Shown until the synced copy is read; null once it is. */
    initial: SyncLibraryItems | null;
}

export type TFilteredLibrary = {
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    songs: BaseSongWithAlbumResponse[];
    videos: BaseVideoResponse[];
    stations: BaseStationResponse[];
    shared: BasePlaylistWithoutMediasResponse[];
};

export interface IUseLibraryDataReturn extends TFilteredLibrary {
    librarySongIds: string[];
    filtered: TFilteredLibrary;
}
