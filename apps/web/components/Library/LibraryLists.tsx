"use client";

import {
    ReactNode,
    useCallback,
    useContext,
    useMemo,
    useState,
    useSyncExternalStore,
    type JSX,
} from "react";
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
import {
    SyncClientContext,
    useOptionalRemoteQuery,
} from "@rockit/ui/headless/sync";
import { Play } from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import { EViewMode } from "@/models/enums/viewMode";
import type { InitialLibrary } from "@/models/interfaces/initialLibrary";
import { ILibraryListsProps } from "@/models/interfaces/library";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { useInView } from "@/hooks/useInView";
import { rockIt } from "@/lib/rockit/rockIt";
import { libraryTopAlbumsQuery } from "@/lib/runtime/libraryQueries";
import { LIBRARY_PAGE_SIZE } from "@/lib/utils/libraryPage";
import DownloadLibraryButton from "@/components/Library/DownloadLibraryButton";
import { useLibraryData } from "@/components/Library/hooks/useLibraryData";
import { useOfflineLibrary } from "@/components/Library/hooks/useOfflineLibrary";
import {
    AlbumCard,
    PlaylistCard,
    SongCard,
    StationCard,
    VideoCard,
} from "@/components/Library/LibraryCards";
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
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/* ------------------------------------------------------- */
/* LAYOUT CONSTANTS                                        */
/* ------------------------------------------------------- */

const GRID_CLASS =
    "grid grid-cols-2 gap-x-3 gap-y-4 px-4 py-4 md:grid-cols-[repeat(auto-fill,_250px)] md:gap-x-4 md:gap-y-5";

const CHIP_GRID_CLASS =
    "grid grid-cols-[repeat(auto-fit,_minmax(200px,250px))] justify-start gap-0.5 px-2 py-1";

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
            <Play className="fill-on-media h-1/2 w-1/2" />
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
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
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
            <NewPlaylistButton variant="card" />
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
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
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
            <NewPlaylistButton variant="card" />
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
    albums,
    playlists,
    videos,
    songs,
    stations,
}: {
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
            <NewPlaylistButton variant="row" />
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

/** Shown until the device's copy of the library is readable. */
function LibraryListsPlaceholder(): JSX.Element {
    return (
        <section aria-busy="true" className="px-4 py-4">
            <div className="skeleton mb-4 h-8 w-48 rounded-md" aria-hidden />
            <div className={GRID_CLASS} aria-hidden>
                {Array.from({ length: 8 }, (_, index) => (
                    <div
                        key={index}
                        className="skeleton aspect-square w-full rounded-md"
                    />
                ))}
            </div>
        </section>
    );
}

/** Whether the synced copy can be read; false on the server and while hydrating. */
function useSyncedCopyReady(): boolean {
    const status = useContext(SyncClientContext)?.status;
    const subscribe = useCallback(
        (onChange: () => void) => status?.listen(onChange) ?? (() => undefined),
        [status]
    );
    return useSyncExternalStore(
        subscribe,
        () => status?.get().hasData ?? false,
        () => false
    );
}

/**
 * The library's lists, read from the synced copy on this device. Until it is
 * readable they show what the server rendered, so the page has content from its
 * first frame; the copy then replaces it in place, without waiting for the
 * network. The placeholder is left for a server that could not answer in time.
 */
export function LibraryLists({
    initial,
    ...props
}: ILibraryListsProps & {
    initial: InitialLibrary | null;
}): JSX.Element {
    const ready = useSyncedCopyReady();
    if (!ready && !initial) return <LibraryListsPlaceholder />;
    return (
        <LibraryListsContent
            {...props}
            initial={ready ? null : (initial?.items ?? null)}
            initialTopAlbums={initial?.topAlbums ?? null}
        />
    );
}

function LibraryListsContent({
    filterMode,
    searchQuery,
    activeType,
    viewMode,
    initial,
    initialTopAlbums,
}: ILibraryListsProps & {
    initial: InitialLibrary["items"] | null;
    initialTopAlbums: InitialLibrary["topAlbums"];
}): JSX.Element {
    const $vocabulary = useVocabulary();
    const { filtered, librarySongIds } = useLibraryData({
        filterMode,
        searchQuery,
        initial,
    });

    const searching = !!searchQuery.trim();

    // Keep the All view bounded too; the playback/search source remains complete.
    const listKey = `${filterMode}:${searchQuery}`;
    const [allPage, setAllPage] = useState({
        key: listKey,
        limit: LIBRARY_PAGE_SIZE,
    });
    const allLimit =
        allPage.key === listKey ? allPage.limit : LIBRARY_PAGE_SIZE;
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
        songs: filtered.songs,
        albums: filtered.albums,
        playlists: filtered.playlists,
        videos: filtered.videos,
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
        useOptionalRemoteQuery(libraryTopAlbumsQuery, null)?.data ??
        initialTopAlbums ??
        [];

    const showAll = activeType === EContentType.All;
    const hasGeneralMatches = [
        filtered.albums,
        filtered.playlists,
        filtered.videos,
        filtered.stations,
    ].some((items) => items.length > 0);

    const handlePlaySongs = async (): Promise<void> => {
        const songs = filtered.songs;
        if (songs.length === 0) return;
        void rockIt.queueManager.startQueue({
            source: "media",
            media: songs,
            listPublicId: "library-songs",
        });
    };

    const handlePlayVideos = async (): Promise<void> => {
        const videos = filtered.videos;
        if (videos.length === 0) return;
        void rockIt.queueManager.startQueue({
            source: "media",
            media: videos,
            listPublicId: "library-videos",
        });
    };

    const handlePlayAlbums = (): void => {
        void rockIt.queueManager.startQueue({
            source: "lists",
            publicIds: filtered.albums.map((album) => album.publicId),
            listPublicId: "library-albums",
        });
    };

    const handlePlayPlaylists = (): void => {
        void rockIt.queueManager.startQueue({
            source: "lists",
            publicIds: filtered.playlists.map((playlist) => playlist.publicId),
            listPublicId: "library-playlists",
        });
    };

    return (
        <section>
            {!searching && (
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
                                <Link
                                    key={album.publicId}
                                    href={album.href}
                                    className="w-40 flex-none transition duration-75 select-none [-webkit-touch-callout:none] md:hover:scale-105"
                                >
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
                                    <p className="mt-1 truncate text-center font-semibold">
                                        {album.name}
                                    </p>
                                    <p
                                        className="text-muted-foreground truncate text-center text-sm"
                                        title={album.subtitle ?? undefined}
                                    >
                                        {album.subtitle}
                                    </p>
                                </Link>{" "}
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

                    {viewMode === EViewMode.List ? (
                        <SectionedAllList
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
                                    limit: allLimit + LIBRARY_PAGE_SIZE,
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
                (filtered.albums.length === 0 ? (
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
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumRow key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {filtered.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        )}
                    </>
                ))}

            {/* ── PLAYLISTS tab ─────────────────────────────────────────── */}
            {activeType === EContentType.Playlists &&
                (filtered.playlists.length === 0 ? (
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
                                <NewPlaylistButton variant="row" />
                                {filtered.playlists.map((pl): JSX.Element => (
                                    <PlaylistRow
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                <NewPlaylistButton variant="card" />
                                {filtered.playlists.map((pl): JSX.Element => (
                                    <PlaylistCard
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                <NewPlaylistButton variant="card" />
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
                (filtered.songs.length === 0 ? (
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
                                {songs.map((s): JSX.Element => (
                                    <SongRow key={s.publicId} song={s} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {songs.map((s): JSX.Element => (
                                    <SongCard key={s.publicId} song={s} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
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
                (filtered.videos.length === 0 ? (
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
                                {videos.map((v): JSX.Element => (
                                    <VideoRow key={v.publicId} video={v} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {videos.map((v): JSX.Element => (
                                    <VideoCard key={v.publicId} video={v} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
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
                (filtered.stations.length === 0 ? (
                    <EmptyState message={$vocabulary.NO_STATIONS} />
                ) : (
                    <>
                        <SectionHeader
                            title={`${$vocabulary.YOUR} ${$vocabulary.RADIO_STATIONS}`}
                        />
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {filtered.stations.map((st): JSX.Element => (
                                    <StationRow
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {filtered.stations.map((st): JSX.Element => (
                                    <StationCard
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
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
