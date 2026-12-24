import {
    EMediaContextAction,
    EMediaContextLocation,
    EMediaType,
    getSearchAlbumPath,
    isDownloadable,
    isFeaturedCollectionId,
    isSongWithAlbum,
} from "@rockit/shared";
import type { LucideIcon } from "lucide-react";
import {
    CloudDownload,
    Download,
    ExternalLink,
    HardDriveDownload,
    Library,
    ListEnd,
    ListIcon,
    ListMinus,
    ListPlus,
    ListStart,
    Pencil,
    Pin,
    Play,
    PlayCircle,
    Radio,
    RefreshCw,
    Shuffle,
    Trash2,
    X,
} from "lucide-react";
import { isSearchResult, type TMediaWithSearch } from "@/models/types/media";
import { isPinnableMedia } from "@/lib/utils/navigationPins";

export interface ActionDef {
    id: EMediaContextAction;
    type: "action" | "submenu";
    icon: LucideIcon;
    labelKey: string;
    mediaTypes: EMediaType[];
    locations?: EMediaContextLocation[];
    excludeLocations?: EMediaContextLocation[];
    condition?: (media: TMediaWithSearch) => boolean;
}

type BlueprintEntry = EMediaContextAction | "---";

const ACTION_REGISTRY: ActionDef[] = [
    {
        id: EMediaContextAction.PinNavigation,
        type: "action",
        icon: Pin,
        labelKey: "NAV_PIN",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist, EMediaType.Artist],
        condition: isPinnableMedia,
    },
    {
        id: EMediaContextAction.Play,
        type: "action",
        icon: Play,
        labelKey: "PLAY",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Station],
        condition: (m) =>
            !isSearchResult(m) ||
            (m.type === "song" && Boolean(m.downloaded && m.publicId)),
    },
    {
        id: EMediaContextAction.AddToPlaylist,
        type: "submenu",
        icon: ListIcon,
        labelKey: "ADD_MEDIA_TO_PLAYLIST",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Station,
            EMediaType.Album,
            EMediaType.Playlist,
            EMediaType.Artist,
        ],
    },
    {
        id: EMediaContextAction.AddToPlaylistAndDownload,
        type: "submenu",
        icon: ListPlus,
        labelKey: "ADD_TO_PLAYLIST_AND_DOWNLOAD",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Album],
        locations: [EMediaContextLocation.SEARCH],
        condition: (m) => isSearchResult(m) && !m.downloaded && !!m.providerUrl,
    },
    {
        id: EMediaContextAction.Navigate,
        type: "action",
        icon: ExternalLink,
        labelKey: "GO_TO_ALBUM",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist, EMediaType.Artist],
        condition: (m) => !isSearchResult(m) || !!getSearchAlbumPath(m),
    },
    {
        id: EMediaContextAction.GoToAlbum,
        type: "action",
        icon: ExternalLink,
        labelKey: "GO_TO_ALBUM",
        mediaTypes: [EMediaType.Song],
        condition: (m) =>
            !isSearchResult(m) && isSongWithAlbum(m) && !!m.album?.url,
    },
    {
        id: EMediaContextAction.AddToLibrary,
        type: "action",
        icon: Library,
        labelKey: "ADD_TO_LIBRARY",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Station,
            EMediaType.Album,
            EMediaType.Playlist,
            EMediaType.Artist,
        ],
        excludeLocations: [EMediaContextLocation.LIBRARY],
        condition: (m) => !isFeaturedCollectionId(m.publicId ?? ""),
    },
    {
        id: EMediaContextAction.RemoveFromLibrary,
        type: "action",
        icon: Library,
        labelKey: "REMOVE_FROM_LIBRARY",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Station,
            EMediaType.Album,
            EMediaType.Playlist,
            EMediaType.Artist,
        ],
        locations: [EMediaContextLocation.LIBRARY],
        condition: (m) => !isFeaturedCollectionId(m.publicId ?? ""),
    },
    {
        id: EMediaContextAction.PlayList,
        type: "action",
        icon: PlayCircle,
        labelKey: "PLAY_LIST",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        condition: (m) =>
            !isSearchResult(m) ||
            (m.type === "album" && !!m.publicId && m.downloaded === true),
    },
    {
        id: EMediaContextAction.AddToQueueTop,
        type: "action",
        icon: ListStart,
        labelKey: "ADD_LIST_TO_QUEUE",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.AddQueueRandom,
        type: "action",
        icon: Shuffle,
        labelKey: "ADD_LIST_RANDOMLY",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.AddToQueueBottom,
        type: "action",
        icon: ListEnd,
        labelKey: "ADD_LIST_TO_BOTTOM",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.DownloadZip,
        type: "action",
        icon: HardDriveDownload,
        labelKey: "DOWNLOAD_ZIP",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Album,
            EMediaType.Playlist,
        ],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.DownloadList,
        type: "action",
        icon: Download,
        labelKey: "DOWNLOAD_LIST_TO_SERVER",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        locations: [
            EMediaContextLocation.LIBRARY,
            EMediaContextLocation.PLAYLIST,
        ],
        condition: (m) =>
            !isSearchResult(m) && !isFeaturedCollectionId(m.publicId),
    },
    {
        id: EMediaContextAction.RetryDownload,
        type: "action",
        icon: RefreshCw,
        labelKey: "RETRY",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Album,
            EMediaType.Playlist,
            EMediaType.Station,
            EMediaType.Artist,
        ],
        locations: [EMediaContextLocation.DOWNLOADS],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.Download,
        type: "action",
        icon: HardDriveDownload,
        labelKey: "DOWNLOAD",
        mediaTypes: [EMediaType.Song, EMediaType.Video],
        condition: (m) =>
            !isSearchResult(m) && isDownloadable(m) && !m.downloaded,
    },
    {
        id: EMediaContextAction.DownloadSearchResultAndPlay,
        type: "action",
        icon: Play,
        labelKey: "DOWNLOAD_AND_PLAY",
        mediaTypes: [EMediaType.Song, EMediaType.Video],
        locations: [EMediaContextLocation.SEARCH],
        condition: (m) => isSearchResult(m) && !m.downloaded,
    },
    {
        id: EMediaContextAction.DownloadSearchResult,
        type: "action",
        icon: HardDriveDownload,
        labelKey: "DOWNLOAD_TO_SERVER",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Album],
        locations: [EMediaContextLocation.SEARCH],
        condition: (m) => isSearchResult(m) && !m.downloaded && !!m.providerUrl,
    },
    {
        id: EMediaContextAction.DownloadSearchResultAndAddToLibrary,
        type: "action",
        icon: HardDriveDownload,
        labelKey: "DOWNLOAD_AND_ADD_TO_LIBRARY",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Album],
        locations: [EMediaContextLocation.SEARCH],
        condition: (m) => isSearchResult(m) && !m.downloaded && !!m.providerUrl,
    },
    {
        id: EMediaContextAction.RemoveFromQueue,
        type: "action",
        icon: X,
        labelKey: "REMOVE_FROM_QUEUE",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Station],
        locations: [EMediaContextLocation.QUEUE],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.AddSongToQueueTop,
        type: "action",
        icon: ListStart,
        labelKey: "ADD_SONG_TO_QUEUE",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Station],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.AddMediaQueueRandom,
        type: "action",
        icon: Shuffle,
        labelKey: "ADD_LIST_RANDOMLY",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Station],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.AddMediaToQueueBottom,
        type: "action",
        icon: ListEnd,
        labelKey: "ADD_LIST_TO_BOTTOM",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Station],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.Redownload,
        type: "action",
        icon: HardDriveDownload,
        labelKey: "REDOWNLOAD",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Album],
        condition: (m) =>
            !isSearchResult(m) &&
            (m.type === "album" ||
                (isDownloadable(m) && Boolean(m.downloaded))),
    },
    {
        id: EMediaContextAction.DeleteMediaFile,
        type: "action",
        icon: Trash2,
        labelKey: "DELETE",
        mediaTypes: [EMediaType.Song, EMediaType.Video, EMediaType.Album],
        condition: (m) =>
            !isSearchResult(m) &&
            (m.type === "album" ||
                (isDownloadable(m) && Boolean(m.downloaded))),
    },
    {
        id: EMediaContextAction.RemoveFromPlaylist,
        type: "action",
        icon: ListMinus,
        labelKey: "REMOVE_FROM_PLAYLIST",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Station,
            EMediaType.Album,
            EMediaType.Playlist,
        ],
        locations: [EMediaContextLocation.PLAYLIST],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.EditMetadata,
        type: "action",
        icon: Pencil,
        labelKey: "EDIT_METADATA",
        mediaTypes: [
            EMediaType.Song,
            EMediaType.Video,
            EMediaType.Album,
            EMediaType.Artist,
        ],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.SaveOffline,
        type: "action",
        icon: CloudDownload,
        labelKey: "SAVE_OFFLINE",
        mediaTypes: [EMediaType.Song],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.DownloadOfflineList,
        type: "action",
        icon: CloudDownload,
        labelKey: "DOWNLOAD_LIST_TO_DEVICE",
        mediaTypes: [EMediaType.Album, EMediaType.Playlist],
        condition: (m) => !isSearchResult(m),
    },
    {
        id: EMediaContextAction.SimilarToSong,
        type: "action",
        icon: Radio,
        labelKey: "SIMILAR_TO_SONG",
        mediaTypes: [EMediaType.Song],
        condition: (m) => !isSearchResult(m),
    },
];

const ACTION_MAP = new Map<EMediaContextAction, ActionDef>(
    ACTION_REGISTRY.map((a) => [a.id, a])
);

function findAction(id: EMediaContextAction): ActionDef | undefined {
    return ACTION_MAP.get(id);
}

const MEDIA_BLUEPRINTS: Partial<Record<EMediaType, BlueprintEntry[]>> = {
    [EMediaType.Song]: [
        EMediaContextAction.Play,
        EMediaContextAction.SimilarToSong,
        EMediaContextAction.AddToPlaylist,
        EMediaContextAction.AddToPlaylistAndDownload,
        "---",
        EMediaContextAction.AddSongToQueueTop,
        EMediaContextAction.AddMediaQueueRandom,
        EMediaContextAction.AddMediaToQueueBottom,
        "---",
        EMediaContextAction.GoToAlbum,
        EMediaContextAction.EditMetadata,
        "---",
        EMediaContextAction.AddToLibrary,
        EMediaContextAction.RemoveFromLibrary,
        "---",
        EMediaContextAction.SaveOffline,
        EMediaContextAction.Download,
        EMediaContextAction.DownloadZip,
        EMediaContextAction.DownloadSearchResultAndPlay,
        EMediaContextAction.DownloadSearchResult,
        EMediaContextAction.DownloadSearchResultAndAddToLibrary,
        EMediaContextAction.RetryDownload,
        EMediaContextAction.Redownload,
        EMediaContextAction.DeleteMediaFile,
        EMediaContextAction.RemoveFromQueue,
        EMediaContextAction.RemoveFromPlaylist,
    ],
    [EMediaType.Video]: [
        EMediaContextAction.Play,
        EMediaContextAction.AddToPlaylist,
        EMediaContextAction.AddToPlaylistAndDownload,
        "---",
        EMediaContextAction.AddSongToQueueTop,
        EMediaContextAction.AddMediaQueueRandom,
        EMediaContextAction.AddMediaToQueueBottom,
        "---",
        EMediaContextAction.EditMetadata,
        "---",
        EMediaContextAction.AddToLibrary,
        EMediaContextAction.RemoveFromLibrary,
        "---",
        EMediaContextAction.Download,
        EMediaContextAction.DownloadZip,
        EMediaContextAction.DownloadSearchResultAndPlay,
        EMediaContextAction.DownloadSearchResult,
        EMediaContextAction.DownloadSearchResultAndAddToLibrary,
        EMediaContextAction.RetryDownload,
        EMediaContextAction.Redownload,
        EMediaContextAction.DeleteMediaFile,
        EMediaContextAction.RemoveFromQueue,
        EMediaContextAction.RemoveFromPlaylist,
    ],
    [EMediaType.Station]: [
        EMediaContextAction.Play,
        EMediaContextAction.AddToPlaylist,
        "---",
        EMediaContextAction.AddSongToQueueTop,
        EMediaContextAction.AddMediaQueueRandom,
        EMediaContextAction.AddMediaToQueueBottom,
        "---",
        EMediaContextAction.AddToLibrary,
        EMediaContextAction.RemoveFromLibrary,
        EMediaContextAction.RemoveFromQueue,
        EMediaContextAction.RemoveFromPlaylist,
    ],
    [EMediaType.Album]: [
        EMediaContextAction.Navigate,
        EMediaContextAction.DownloadSearchResult,
        EMediaContextAction.DownloadSearchResultAndAddToLibrary,
        EMediaContextAction.AddToPlaylistAndDownload,
        "---",
        EMediaContextAction.PinNavigation,
        EMediaContextAction.PlayList,
        EMediaContextAction.AddToPlaylist,
        "---",
        EMediaContextAction.EditMetadata,
        "---",
        EMediaContextAction.AddToLibrary,
        EMediaContextAction.RemoveFromLibrary,
        "---",
        EMediaContextAction.AddToQueueTop,
        EMediaContextAction.AddQueueRandom,
        EMediaContextAction.AddToQueueBottom,
        "---",
        EMediaContextAction.DownloadList,
        EMediaContextAction.Redownload,
        EMediaContextAction.DownloadOfflineList,
        EMediaContextAction.DownloadZip,
        EMediaContextAction.RemoveFromPlaylist,
    ],
    [EMediaType.Playlist]: [
        EMediaContextAction.PinNavigation,
        EMediaContextAction.PlayList,
        EMediaContextAction.AddToPlaylist,
        EMediaContextAction.Navigate,
        "---",
        EMediaContextAction.AddToLibrary,
        EMediaContextAction.RemoveFromLibrary,
        "---",
        EMediaContextAction.AddToQueueTop,
        EMediaContextAction.AddQueueRandom,
        EMediaContextAction.AddToQueueBottom,
        EMediaContextAction.DownloadList,
        EMediaContextAction.DownloadOfflineList,
        EMediaContextAction.DownloadZip,
        EMediaContextAction.RemoveFromPlaylist,
    ],
    [EMediaType.Artist]: [
        EMediaContextAction.PinNavigation,
        EMediaContextAction.AddToPlaylist,
        EMediaContextAction.Navigate,
        "---",
        EMediaContextAction.EditMetadata,
        "---",
        EMediaContextAction.AddToLibrary,
    ],
};

export function getActionsForMedia(
    media: TMediaWithSearch,
    location: EMediaContextLocation,
    authenticated = true
): (ActionDef | { type: "separator" })[] {
    const blueprint = MEDIA_BLUEPRINTS[media.type as EMediaType] ?? [];

    const raw = blueprint.map(
        (entry): ActionDef | { type: "separator" } | null => {
            if (entry === "---") return { type: "separator" };
            const action = findAction(entry);
            if (!action) return null;
            return action;
        }
    );

    const visible = raw.filter(
        (item): item is ActionDef | { type: "separator" } => {
            if (!item) return false;
            if (item.type === "separator") return true;
            if (
                !authenticated &&
                ![
                    EMediaContextAction.Play,
                    EMediaContextAction.Navigate,
                    EMediaContextAction.GoToAlbum,
                    EMediaContextAction.PlayList,
                    EMediaContextAction.AddToQueueTop,
                    EMediaContextAction.AddQueueRandom,
                    EMediaContextAction.AddToQueueBottom,
                    EMediaContextAction.AddSongToQueueTop,
                    EMediaContextAction.AddMediaQueueRandom,
                    EMediaContextAction.AddMediaToQueueBottom,
                    EMediaContextAction.RemoveFromQueue,
                ].includes(item.id)
            )
                return false;

            if (!item.mediaTypes.includes(media.type as EMediaType))
                return false;
            if (item.locations && !item.locations.includes(location))
                return false;
            if (
                item.excludeLocations &&
                item.excludeLocations.includes(location)
            )
                return false;
            if (item.condition && !item.condition(media)) return false;
            return true;
        }
    );

    return visible.filter((item, index, arr) => {
        if (item.type !== "separator") return true;
        if (index === 0 || index === arr.length - 1) return false;
        if (arr[index - 1].type === "separator") return false;
        return true;
    });
}
