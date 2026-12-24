"use client";

import { ReactNode, useMemo, useState, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseSongWithoutAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";
import { EContentType } from "@/models/enums/contentType";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import { ILibraryListsProps } from "@/models/interfaces/library";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { useInView } from "@/hooks/useInView";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    expandAlbumsToPlayable,
    expandPlaylistsToPlayable,
} from "@/lib/services/mediaService";
import DownloadLibraryButton from "@/components/Library/DownloadLibraryButton";
import { useOfflineLibrary } from "@/components/Library/hooks/useOfflineLibrary";
import {
    AlbumCard,
    PlaylistCard,
    SongCard,
    StationCard,
    VideoCard,
} from "@/components/Library/LibraryCards";
import { LibraryFolderCard } from "@/components/Library/LibraryFolderCard";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import {
    AlbumRow,
    PlaylistRow,
    SongRow,
    StationRow,
    VideoRow,
} from "@/components/Library/LibraryRows";
import { LibrarySongSearchResults } from "@/components/Library/LibrarySongSearchResults";
import NewPlaylistButton from "@/components/Library/NewPlaylistButton";
import PlayLibraryButton from "@/components/Library/PlayLibraryButton";
import RockitFeaturedLists from "@/components/Library/RockitFeaturedLists";
import NavigationPinMenu from "@/components/Navigation/NavigationPinMenu";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import {
    CollectionPlay,
    PlaybackGlyph,
} from "@/components/ui/Playback/Playback";

/* ------------------------------------------------------- */
/* LAYOUT CONSTANTS                                        */
/* ------------------------------------------------------- */

const GRID_CLASS = "library-grid px-4 py-4";

const CHIP_GRID_CLASS = "library-list px-2 py-1";

/* ------------------------------------------------------- */
/* INTERLEAVE UTILITY                                      */
/* ------------------------------------------------------- */

type AllGridItem =
    | { kind: "playlist"; item: BasePlaylistWithoutMediasResponse }
    | { kind: "album"; item: BaseAlbumWithoutSongsResponse }
    | { kind: "video"; item: BaseVideoResponse }
    | { kind: "song"; item: BaseSongWithoutAlbumResponse }
    | { kind: "station"; item: BaseStationResponse };

function interleaveGridItems(
    playlists: BasePlaylistWithoutMediasResponse[],
    albums: BaseAlbumWithoutSongsResponse[],
    videos: BaseVideoResponse[],
    songs: BaseSongWithoutAlbumResponse[],
    stations: BaseStationResponse[]
): AllGridItem[] {
    const sources: AllGridItem[][] = [
        playlists.map((p) => ({ kind: "playlist" as const, item: p })),
        albums.map((a) => ({ kind: "album" as const, item: a })),
        videos.map((v) => ({ kind: "video" as const, item: v })),
        songs.map((s) => ({ kind: "song" as const, item: s })),
        stations.map((s) => ({ kind: "station" as const, item: s })),
    ];
    const maxLen = Math.max(...sources.map((a) => a.length));
    const result: AllGridItem[] = [];
    for (let i = 0; i < maxLen; i++) {
        for (const arr of sources) {
            if (i < arr.length) result.push(arr[i]);
        }
    }
    return result;
}

/* ------------------------------------------------------- */
/* SHARED UI PRIMITIVES                                    */
/* ------------------------------------------------------- */

function SectionPlayButton({
    onClick,
    label,
}: {
    onClick: () => void;
    label: string;
}): JSX.Element {
    return (
        <button
            onClick={onClick}
            title={label}
            className="from-primary to-brand-light flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-linear-to-r transition-transform md:hover:scale-105"
        >
            <span className="text-on-media [&>svg]:size-4">
                <PlaybackGlyph />
            </span>
        </button>
    );
}

function SectionHeader({
    title,
    rightElement,
}: {
    title: string;
    rightElement?: ReactNode;
}): JSX.Element {
    return (
        <div className="flex items-center px-4 pt-4 pb-3">
            <h2 className="text-2xl font-bold text-balance md:text-3xl">
                {title}
            </h2>
            {rightElement && <div className="ml-4">{rightElement}</div>}
        </div>
    );
}

function EmptyState({ message }: { message: string }): JSX.Element {
    return (
        <div className="text-subtle-foreground flex items-center justify-center py-16">
            <p className="text-base font-medium">{message}</p>
        </div>
    );
}

/* ------------------------------------------------------- */
/* ALL TAB — GRID (grouped by type)                        */
/* ------------------------------------------------------- */

function SectionedAllGrid({
    leading,
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
    leading: ReactNode;
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    videos: BaseVideoResponse[];
    songs: BaseSongWithoutAlbumResponse[];
    stations: BaseStationResponse[];
}): JSX.Element {
    const mixed = useMemo(
        () => interleaveGridItems(playlists, albums, videos, songs, stations),
        [playlists, albums, videos, songs, stations]
    );

    return (
        <div className={GRID_CLASS}>
            {leading}
            {mixed.map((m): JSX.Element => {
                switch (m.kind) {
                    case "playlist":
                        return (
                            <PlaylistCard
                                key={m.item.publicId}
                                playlist={m.item}
                            />
                        );
                    case "album":
                        return (
                            <AlbumCard key={m.item.publicId} album={m.item} />
                        );
                    case "video":
                        return (
                            <VideoCard key={m.item.publicId} video={m.item} />
                        );
                    case "song":
                        return <SongCard key={m.item.publicId} song={m.item} />;
                    case "station":
                        return (
                            <StationCard
                                key={m.item.publicId}
                                station={m.item}
                            />
                        );
                }
            })}
        </div>
    );
}

/**
 * "All" tab in masonry mode: all items interleaved in a masonry grid.
 */
function SectionedAllMasonry({
    leading,
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
    leading: ReactNode;
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    videos: BaseVideoResponse[];
    songs: BaseSongWithoutAlbumResponse[];
    stations: BaseStationResponse[];
}): JSX.Element {
    const mixed = useMemo(
        () => interleaveGridItems(playlists, albums, videos, songs, stations),
        [playlists, albums, videos, songs, stations]
    );

    return (
        <div className="masonry-grid px-4 pt-4 pb-4">
            {leading}
            {mixed.map((m): JSX.Element => {
                switch (m.kind) {
                    case "playlist":
                        return (
                            <PlaylistCard
                                key={m.item.publicId}
                                playlist={m.item}
                            />
                        );
                    case "album":
                        return (
                            <AlbumCard key={m.item.publicId} album={m.item} />
                        );
                    case "video":
                        return (
                            <VideoCard key={m.item.publicId} video={m.item} />
                        );
                    case "song":
                        return <SongCard key={m.item.publicId} song={m.item} />;
                    case "station":
                        return (
                            <StationCard
                                key={m.item.publicId}
                                station={m.item}
                            />
                        );
                }
            })}
        </div>
    );
}

/**
 * "All" tab in list mode: all items interleaved in a single grid of rows.
 */
function SectionedAllList({
    leading,
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
    leading: ReactNode;
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    videos: BaseVideoResponse[];
    songs: BaseSongWithoutAlbumResponse[];
    stations: BaseStationResponse[];
}): JSX.Element {
    const mixed = useMemo(
        () => interleaveGridItems(playlists, albums, videos, songs, stations),
        [playlists, albums, videos, songs, stations]
    );

    return (
        <div className={CHIP_GRID_CLASS}>
            {leading}
            {mixed.map((m): JSX.Element => {
                switch (m.kind) {
                    case "playlist":
                        return (
                            <PlaylistRow
                                key={m.item.publicId}
                                playlist={m.item}
                            />
                        );
                    case "album":
                        return (
                            <AlbumRow key={m.item.publicId} album={m.item} />
                        );
                    case "video":
                        return (
                            <VideoRow key={m.item.publicId} video={m.item} />
                        );
                    case "song":
                        return <SongRow key={m.item.publicId} song={m.item} />;
                    case "station":
                        return (
                            <StationRow
                                key={m.item.publicId}
                                station={m.item}
                            />
                        );
                }
            })}
        </div>
    );
}

/* ------------------------------------------------------- */
/* OFFLINE TAB — grid of everything saved offline          */
/* ------------------------------------------------------- */

function OfflineMix({
    albums,
    playlists,
    songs,
    videos,
    viewMode,
}: {
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    songs: BaseSongWithAlbumResponse[];
    videos: BaseVideoResponse[];
    viewMode: EViewMode;
}): JSX.Element {
    const mixed = useMemo(
        () => interleaveGridItems(playlists, albums, videos, songs, []),
        [playlists, albums, videos, songs]
    );

    if (viewMode === EViewMode.List) {
        return (
            <div className={CHIP_GRID_CLASS}>
                {mixed.map((m): JSX.Element => {
                    switch (m.kind) {
                        case "playlist":
                            return (
                                <PlaylistRow
                                    key={m.item.publicId}
                                    playlist={m.item}
                                />
                            );
                        case "album":
                            return (
                                <AlbumRow
                                    key={m.item.publicId}
                                    album={m.item}
                                />
                            );
                        case "video":
                            return (
                                <VideoRow
                                    key={m.item.publicId}
                                    video={m.item}
                                />
                            );
                        case "song":
                            return (
                                <SongRow key={m.item.publicId} song={m.item} />
                            );
                        case "station":
                            return <></>;
                    }
                })}
            </div>
        );
    }

    if (viewMode === EViewMode.Masonry) {
        return (
            <div className="masonry-grid px-4 pt-4 pb-4">
                {mixed.map((m): JSX.Element => {
                    switch (m.kind) {
                        case "playlist":
                            return (
                                <PlaylistCard
                                    key={m.item.publicId}
                                    playlist={m.item}
                                />
                            );
                        case "album":
                            return (
                                <AlbumCard
                                    key={m.item.publicId}
                                    album={m.item}
                                />
                            );
                        case "video":
                            return (
                                <VideoCard
                                    key={m.item.publicId}
                                    video={m.item}
                                />
                            );
                        case "song":
                            return (
                                <SongCard key={m.item.publicId} song={m.item} />
                            );
                        case "station":
                            return <></>;
                    }
                })}
            </div>
        );
    }

    return (
        <div className={GRID_CLASS}>
            {mixed.map((m): JSX.Element => {
                switch (m.kind) {
                    case "playlist":
                        return (
                            <PlaylistCard
                                key={m.item.publicId}
                                playlist={m.item}
                            />
                        );
                    case "album":
                        return (
                            <AlbumCard key={m.item.publicId} album={m.item} />
                        );
                    case "video":
                        return (
                            <VideoCard key={m.item.publicId} video={m.item} />
                        );
                    case "song":
                        return <SongCard key={m.item.publicId} song={m.item} />;
                    case "station":
                        return <></>;
                }
            })}
        </div>
    );
}

/* ------------------------------------------------------- */
/* MAIN EXPORT                                             */
/* ------------------------------------------------------- */

export function LibraryLists({
    initialData,
    filterMode,
    searchQuery,
    activeType,
    viewMode,
    library,
}: ILibraryListsProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const session = useSession();
    const { filtered: matching, librarySongIds } = library;
    const folderState = useLibraryFoldersContext();
    const folderId = folderState?.folderId ?? null;

    const searching = !!searchQuery.trim();

    // A search looks everywhere. Otherwise only what is directly in the open
    // folder, or at the top level, is listed next to the folders found there.
    const locations = folderState?.locations;
    const filtered = useMemo(() => {
        if (searching || !locations) return matching;
        const here = <T extends { publicId: string }>(items: T[]): T[] =>
            items.filter(
                (item) => (locations[item.publicId] ?? null) === folderId
            );
        return {
            ...matching,
            albums: here(matching.albums),
            playlists: here(matching.playlists),
            songs: here(matching.songs),
            videos: here(matching.videos),
            stations: here(matching.stations),
        };
    }, [searching, locations, matching, folderId]);
    // "Play all" on the library page includes what is inside its folders.
    const playable = folderId ? filtered : matching;
    const query = searchQuery.trim().toLowerCase();
    const folders = (folderState?.folders ?? []).filter((folder) =>
        searching
            ? folder.name.toLowerCase().includes(query)
            : folder.parentPublicId === folderId
    );
    if (filterMode === EFilterMode.ASC || filterMode === EFilterMode.DESC)
        folders.sort(
            (a, b) =>
                a.name.localeCompare(b.name) *
                (filterMode === EFilterMode.ASC ? 1 : -1)
        );
    const folderCards = folders.map((folder) => (
        <LibraryFolderCard key={folder.publicId} folder={folder} />
    ));
    const leading = (variant: "card" | "row"): JSX.Element => (
        <>
            {!folderId && <NewPlaylistButton variant={variant} />}
            {folderCards}
        </>
    );

    // Keep the All view bounded too; the playback/search source remains complete.
    const listKey = `${filterMode}:${searchQuery}`;
    const [allPage, setAllPage] = useState({ key: listKey, limit: 100 });
    const allLimit = allPage.key === listKey ? allPage.limit : 100;
    const allHasMore = [
        filtered.albums,
        filtered.playlists,
        filtered.videos,
        searching ? [] : filtered.songs,
        filtered.stations,
    ].some((items) => items.length > allLimit);

    const isOffline = activeType === EContentType.Offline;
    const offline = useOfflineLibrary({
        enabled: isOffline,
        songs: matching.songs,
        albums: matching.albums,
        playlists: matching.playlists,
        videos: matching.videos,
    });

    // Incremental rendering for the lists that can grow very large (songs,
    // videos). Small libraries render everything immediately — zero overhead.
    const [songsSentinel, songsSentinelInView] = useInView<HTMLDivElement>();
    const [videosSentinel, videosSentinelInView] = useInView<HTMLDivElement>();
    const songs = useIncrementalList<BaseSongWithAlbumResponse>(
        filtered.songs,
        songsSentinelInView
    );
    const videos = useIncrementalList<BaseVideoResponse>(
        filtered.videos,
        videosSentinelInView
    );

    const TOP_LIMIT = 5;
    const topAlbums =
        session?.username === initialData.username ? initialData.topAlbums : [];

    const showAll = activeType === EContentType.All;
    const hasGeneralMatches = [
        filtered.albums,
        filtered.playlists,
        filtered.videos,
        filtered.stations,
        folders,
    ].some((items) => items.length > 0);

    const handlePlaySongs = async (): Promise<void> => {
        const songs = playable.songs;
        if (songs.length === 0) return;
        rockIt.queueManager.setMedia(songs, "library-songs");
        rockIt.queueManager.setQueueMediaId(0);
        rockIt.mediaPlayerManager.play();
    };

    const handlePlayVideos = async (): Promise<void> => {
        const videos = playable.videos;
        if (videos.length === 0) return;
        rockIt.queueManager.setMedia(videos, "library-videos");
        rockIt.queueManager.setQueueMediaId(0);
        rockIt.mediaPlayerManager.play();
    };

    const handlePlayAlbums = async (): Promise<void> => {
        if (playable.albums.length === 0) return;
        let hadFailures = false;
        const albumSongs = await expandAlbumsToPlayable(playable.albums, () => {
            hadFailures = true;
        });
        if (hadFailures)
            rockIt.notificationManager.notifyWarn(
                $vocabulary.ERROR_GETTING_QUEUE
            );
        if (albumSongs.length === 0) return;
        rockIt.queueManager.setMedia(albumSongs, "library-albums");
        rockIt.queueManager.setQueueMediaId(0);
        rockIt.mediaPlayerManager.play();
    };

    const handlePlayPlaylists = async (): Promise<void> => {
        if (playable.playlists.length === 0) return;
        let hadFailures = false;
        const playlistSongs = await expandPlaylistsToPlayable(
            playable.playlists,
            () => {
                hadFailures = true;
            }
        );
        if (hadFailures)
            rockIt.notificationManager.notifyWarn(
                $vocabulary.ERROR_GETTING_QUEUE
            );
        if (playlistSongs.length === 0) return;
        rockIt.queueManager.setMedia(playlistSongs, "library-playlists");
        rockIt.queueManager.setQueueMediaId(0);
        rockIt.mediaPlayerManager.play();
    };

    return (
        <section>
            {!searching && !folderId && (
                <>
                    {/* Recommended by Rockit Section */}
                    <SectionHeader title={$vocabulary.FEATURED_LISTS} />
                    <div className="scrollbar-thin scrollbar-thumb-neutral-600 scrollbar-track-transparent mb-4 flex gap-4 overflow-x-auto px-4 py-2 pb-2">
                        <RockitFeaturedLists />

                        {topAlbums.slice(0, TOP_LIMIT).map((album) => (
                            <NavigationPinMenu
                                key={album.publicId}
                                publicId={album.publicId}
                                title={album.name}
                                cover={album.imageUrl}
                                className="w-40 shrink-0"
                            >
                                <div className="play-target relative">
                                    <Link
                                        href={album.href}
                                        className="block w-40 select-none [-webkit-touch-callout:none]"
                                    >
                                        <div className="play-collection rounded-md">
                                            <Image
                                                alt={album.name}
                                                src={
                                                    album.imageUrl ??
                                                    "/song-placeholder.png"
                                                }
                                                width={160}
                                                height={160}
                                                className="aspect-square w-full rounded-md object-cover select-none"
                                            />
                                        </div>
                                        <p className="mt-1 truncate text-center font-semibold">
                                            {album.name}
                                        </p>
                                        <p
                                            className="text-muted-foreground truncate text-center text-sm"
                                            title={album.subtitle ?? undefined}
                                        >
                                            {album.subtitle}
                                        </p>
                                    </Link>
                                    <CollectionPlay
                                        id={album.publicId}
                                        name={album.name}
                                    />
                                </div>
                            </NavigationPinMenu>
                        ))}
                    </div>
                </>
            )}

            {searching && (showAll || activeType === EContentType.Songs) && (
                <LibrarySongSearchResults
                    query={searchQuery}
                    filterMode={filterMode}
                    viewMode={viewMode}
                    directSongs={filtered.songs}
                    librarySongIds={librarySongIds}
                />
            )}

            {showAll && (!searching || hasGeneralMatches) && (
                <>
                    {!folderId && (
                        <SectionHeader
                            title={$vocabulary.YOUR_ALBUMS_PLAYLISTS}
                            rightElement={
                                !searching ? (
                                    <div className="flex items-center gap-2">
                                        <PlayLibraryButton />
                                        <DownloadLibraryButton />
                                    </div>
                                ) : undefined
                            }
                        />
                    )}
                    {folderId &&
                        !hasGeneralMatches &&
                        !filtered.songs.length && (
                            <EmptyState message={$vocabulary.NO_MEDIA_FOUND} />
                        )}

                    {viewMode === EViewMode.List ? (
                        <SectionedAllList
                            leading={leading("row")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={
                                searching
                                    ? []
                                    : filtered.songs.slice(0, allLimit)
                            }
                            stations={filtered.stations.slice(0, allLimit)}
                        />
                    ) : viewMode === EViewMode.Masonry ? (
                        <SectionedAllMasonry
                            leading={leading("card")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={
                                searching
                                    ? []
                                    : filtered.songs.slice(0, allLimit)
                            }
                            stations={filtered.stations.slice(0, allLimit)}
                        />
                    ) : (
                        <SectionedAllGrid
                            leading={leading("card")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={
                                searching
                                    ? []
                                    : filtered.songs.slice(0, allLimit)
                            }
                            stations={filtered.stations.slice(0, allLimit)}
                        />
                    )}
                    {allHasMore && (
                        <button
                            type="button"
                            onClick={() =>
                                setAllPage({
                                    key: listKey,
                                    limit: allLimit + 100,
                                })
                            }
                            className="mx-auto my-4 block rounded-lg px-4 py-2 text-sm"
                        >
                            {$vocabulary.SEARCH_LOAD_MORE}
                        </button>
                    )}
                </>
            )}

            {/* ── OFFLINE tab ───────────────────────────────────────────── */}
            {isOffline &&
                (offline.totalCount === 0 ? (
                    <EmptyState message={$vocabulary.NO_OFFLINE_MEDIA} />
                ) : (
                    <>
                        <SectionHeader title={$vocabulary.OFFLINE} />
                        <OfflineMix
                            albums={offline.albums}
                            playlists={offline.playlists}
                            songs={offline.songs}
                            videos={offline.videos}
                            viewMode={viewMode}
                        />
                    </>
                ))}

            {/* ── ALBUMS tab ────────────────────────────────────────────── */}
            {activeType === EContentType.Albums &&
                (filtered.albums.length + folders.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_ALBUMS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.ALBUMS}`}
                            rightElement={
                                <SectionPlayButton
                                    onClick={handlePlayAlbums}
                                    label={$vocabulary.LIBRARY_PLAY_ALL_ALBUMS}
                                />
                            }
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {folderCards}
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumRow key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {folderCards}
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {folderCards}
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        )}
                    </>
                ))}

            {/* ── PLAYLISTS tab ─────────────────────────────────────────── */}
            {activeType === EContentType.Playlists &&
                (filtered.playlists.length + folders.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_PLAYLISTS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.PLAYLISTS}`}
                            rightElement={
                                <SectionPlayButton
                                    onClick={handlePlayPlaylists}
                                    label={
                                        $vocabulary.LIBRARY_PLAY_ALL_PLAYLISTS
                                    }
                                />
                            }
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {leading("row")}
                                {filtered.playlists.map((pl): JSX.Element => (
                                    <PlaylistRow
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {leading("card")}
                                {filtered.playlists.map((pl): JSX.Element => (
                                    <PlaylistCard
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {leading("card")}
                                {filtered.playlists.map((pl): JSX.Element => (
                                    <PlaylistCard
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        )}
                    </>
                ))}

            {/* ── SONGS tab ─────────────────────────────────────────────── */}
            {activeType === EContentType.Songs &&
                !searching &&
                (filtered.songs.length + folders.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_SONGS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.SONGS}`}
                            rightElement={
                                <SectionPlayButton
                                    onClick={handlePlaySongs}
                                    label={$vocabulary.LIBRARY_PLAY_ALL_SONGS}
                                />
                            }
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {folderCards}
                                {songs.map((s): JSX.Element => (
                                    <SongRow key={s.publicId} song={s} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {folderCards}
                                {songs.map((s): JSX.Element => (
                                    <SongCard key={s.publicId} song={s} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {folderCards}
                                {songs.map((s): JSX.Element => (
                                    <SongCard key={s.publicId} song={s} />
                                ))}
                            </div>
                        )}
                        <div ref={songsSentinel} aria-hidden />
                    </>
                ))}

            {/* ── VIDEOS tab ────────────────────────────────────────────── */}
            {activeType === EContentType.Videos &&
                (filtered.videos.length + folders.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_VIDEOS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.VIDEOS}`}
                            rightElement={
                                <SectionPlayButton
                                    onClick={handlePlayVideos}
                                    label={$vocabulary.LIBRARY_PLAY_ALL_VIDEOS}
                                />
                            }
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {folderCards}
                                {videos.map((v): JSX.Element => (
                                    <VideoRow key={v.publicId} video={v} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {folderCards}
                                {videos.map((v): JSX.Element => (
                                    <VideoCard key={v.publicId} video={v} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {folderCards}
                                {videos.map((v): JSX.Element => (
                                    <VideoCard key={v.publicId} video={v} />
                                ))}
                            </div>
                        )}
                        <div ref={videosSentinel} aria-hidden />
                    </>
                ))}

            {/* ── STATIONS tab ──────────────────────────────────────────── */}
            {activeType === EContentType.Stations &&
                (filtered.stations.length + folders.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_STATIONS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.RADIO_STATIONS}`}
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {folderCards}
                                {filtered.stations.map((st): JSX.Element => (
                                    <StationRow
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {folderCards}
                                {filtered.stations.map((st): JSX.Element => (
                                    <StationCard
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {folderCards}
                                {filtered.stations.map((st): JSX.Element => (
                                    <StationCard
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        )}
                    </>
                ))}
        </section>
    );
}
