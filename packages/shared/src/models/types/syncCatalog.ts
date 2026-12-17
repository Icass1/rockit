import type {
    BaseSongWithAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";

/**
 * A synced song, video or station as the UI and the player take it: the
 * ``media`` row with its album and artists rebuilt from their own rows.
 */
export type SyncPlayable =
    BaseSongWithAlbumResponse | BaseVideoResponse | BaseStationResponse;
