"use client";

import { ReactNode, useMemo, useState, type JSX } from "react";
import {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseSongWithoutAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";
import { EContentType } from "@/models/enums/contentType";
import { EViewMode } from "@/models/enums/viewMode";
import { ILibraryListsProps } from "@/models/interfaces/library";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { useInView } from "@/hooks/useInView";
import {
    AlbumCard,
    PlaylistCard,
    SongCard,
    StationCard,
    VideoCard,
} from "@/components/Library/LibraryCards";
import { LibraryFolderCard } from "@/components/Library/LibraryFolderCard";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { LibraryMediaSearchResults } from "@/components/Library/LibraryMediaSearchResults";
import {
    AlbumRow,
    PlaylistRow,
    SongRow,
    StationRow,
    VideoRow,
} from "@/components/Library/LibraryRows";
import NewPlaylistButton from "@/components/Library/NewPlaylistButton";
import { SharedMedias } from "@/components/Library/SharedMedias";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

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
    filterMode,
    searchQuery,
    activeType,
    viewMode,
    library,
    view,
}: ILibraryListsProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const { all: saved } = library;
    const { here: filtered, inside, folders, offline, search } = view;
    const folderId = useLibraryFoldersContext()?.folderId ?? null;
    const searching = !!searchQuery.trim();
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
        filtered.songs,
        filtered.stations,
    ].some((items) => items.length > allLimit);

    const isOffline = activeType === EContentType.Offline;
    // Incremental rendering for the lists that can grow very large (songs,
    // videos). Small libraries render everything immediately — zero overhead.
    const [songsSentinel, songsSentinelInView] = useInView<HTMLDivElement>();
    const [videosSentinel, videosSentinelInView] = useInView<HTMLDivElement>();
    const songs = useIncrementalList<BaseSongWithAlbumResponse>(
        inside.songs,
        songsSentinelInView
    );
    const videos = useIncrementalList<BaseVideoResponse>(
        inside.videos,
        videosSentinelInView
    );

    const showAll = activeType === EContentType.All;
    const hasMatches = [
        filtered.albums,
        filtered.playlists,
        filtered.songs,
        filtered.videos,
        filtered.stations,
        folders,
    ].some((items) => items.length > 0);

    const libraryIds = useMemo(
        () =>
            new Set(
                [
                    ...saved.albums,
                    ...saved.playlists,
                    ...saved.songs,
                    ...saved.videos,
                    ...saved.stations,
                ].map((media) => media.publicId)
            ),
        [saved]
    );

    return (
        <section>
            {showAll && (!searching || hasMatches) && (
                <>
                    {folderId && !hasMatches && (
                        <EmptyState message={$vocabulary.NO_MEDIA_FOUND} />
                    )}

                    {viewMode === EViewMode.List ? (
                        <SectionedAllList
                            leading={leading("row")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={filtered.songs.slice(0, allLimit)}
                            stations={filtered.stations.slice(0, allLimit)}
                        />
                    ) : viewMode === EViewMode.Masonry ? (
                        <SectionedAllMasonry
                            leading={leading("card")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={filtered.songs.slice(0, allLimit)}
                            stations={filtered.stations.slice(0, allLimit)}
                        />
                    ) : (
                        <SectionedAllGrid
                            leading={leading("card")}
                            albums={filtered.albums.slice(0, allLimit)}
                            playlists={filtered.playlists.slice(0, allLimit)}
                            videos={filtered.videos.slice(0, allLimit)}
                            songs={filtered.songs.slice(0, allLimit)}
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

            {/* ── FOLDERS tab ───────────────────────────────────────────── */}
            {activeType === EContentType.Folders &&
                (folders.length === 0 ? (
                    <EmptyState message={$vocabulary.SEARCH_NO_RESULTS} />
                ) : (
                    <div
                        className={
                            viewMode === EViewMode.List
                                ? CHIP_GRID_CLASS
                                : viewMode === EViewMode.Masonry
                                  ? "masonry-grid px-4 pt-4 pb-4"
                                  : GRID_CLASS
                        }
                    >
                        {folderCards}
                    </div>
                ))}

            {/* ── SHARED tab ────────────────────────────────────────────── */}
            {activeType === EContentType.Shared && (
                <SharedMedias
                    shared={view.shared}
                    medias={view.sharedMatches}
                    viewMode={viewMode}
                    libraryIds={libraryIds}
                />
            )}

            {/* ── OFFLINE tab ───────────────────────────────────────────── */}
            {isOffline &&
                (Object.values(offline).every((items) => items.length === 0) ? (
                    <EmptyState
                        message={
                            searching
                                ? $vocabulary.SEARCH_NO_RESULTS
                                : $vocabulary.NO_OFFLINE_MEDIA
                        }
                    />
                ) : (
                    <>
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
                (inside.albums.length === 0 ? (
                    !searching && <EmptyState message={$vocabulary.NO_ALBUMS} />
                ) : (
                    <>
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {inside.albums.map((al): JSX.Element => (
                                    <AlbumRow key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {inside.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {inside.albums.map((al): JSX.Element => (
                                    <AlbumCard key={al.publicId} album={al} />
                                ))}
                            </div>
                        )}
                    </>
                ))}

            {/* ── PLAYLISTS tab ─────────────────────────────────────────── */}
            {activeType === EContentType.Playlists &&
                (inside.playlists.length === 0 ? (
                    !searching && (
                        <EmptyState message={$vocabulary.NO_PLAYLISTS} />
                    )
                ) : (
                    <>
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {!folderId && (
                                    <NewPlaylistButton variant="row" />
                                )}
                                {inside.playlists.map((pl): JSX.Element => (
                                    <PlaylistRow
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {!folderId && (
                                    <NewPlaylistButton variant="card" />
                                )}
                                {inside.playlists.map((pl): JSX.Element => (
                                    <PlaylistCard
                                        key={pl.publicId}
                                        playlist={pl}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {!folderId && (
                                    <NewPlaylistButton variant="card" />
                                )}
                                {inside.playlists.map((pl): JSX.Element => (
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
                (inside.songs.length === 0 ? (
                    !searching && <EmptyState message={$vocabulary.NO_SONGS} />
                ) : (
                    <>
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
                (inside.videos.length === 0 ? (
                    !searching && <EmptyState message={$vocabulary.NO_VIDEOS} />
                ) : (
                    <>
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
                (inside.stations.length === 0 ? (
                    !searching && (
                        <EmptyState message={$vocabulary.NO_STATIONS} />
                    )
                ) : (
                    <>
                        {viewMode === EViewMode.List ? (
                            <div className={CHIP_GRID_CLASS}>
                                {inside.stations.map((st): JSX.Element => (
                                    <StationRow
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : viewMode === EViewMode.Masonry ? (
                            <div className="masonry-grid px-4 pt-4 pb-4">
                                {inside.stations.map((st): JSX.Element => (
                                    <StationCard
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={GRID_CLASS}>
                                {inside.stations.map((st): JSX.Element => (
                                    <StationCard
                                        key={st.publicId}
                                        station={st}
                                    />
                                ))}
                            </div>
                        )}
                    </>
                ))}

            {/* The matches above are instant; this one asks the server. */}
            {view.searchesCollections && (
                <LibraryMediaSearchResults
                    search={search}
                    medias={view.found}
                    viewMode={viewMode}
                    libraryIds={libraryIds}
                    hasInstantMatches={
                        view.listed.length > view.found.length ||
                        (showAll && folders.length > 0)
                    }
                />
            )}
        </section>
    );
}
