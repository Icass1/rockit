"use client";

import { CSSProperties, JSX, ReactNode, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
    BaseAlbumWithoutSongsResponse,
    BaseArtistResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithoutAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
} from "@/dto";
import {
    EMediaContextLocation,
    TMediaWithSearch,
    Vocabulary,
} from "@rockit/shared";
import { SquareCheck, SquareDashed } from "lucide-react";
import { isDownloadable } from "@/models/types/media";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import { videoAspectRatio } from "@/lib/utils/videoAspectRatio";
import Artists from "@/components/Artists/Artists";
import { DownloadStatusIcon } from "@/components/DownloadStatusIcon/DownloadStatusIcon";
import { LibraryDragDropSurface } from "@/components/Library/LibraryDragDrop";
import {
    isZippable,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { OfflineIndicator } from "@/components/OfflineIndicator/OfflineIndicator";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import {
    CollectionPlay,
    PlaybackArt,
    toggleCurrent,
} from "@/components/ui/Playback/Playback";

/**
 * Largest cover size in pixels, used to pick the image to download. Cards fill
 * their column; `.library-grid` and `.masonry-grid` bound the column width.
 */
const COVER_PX = 300;
const COVER_SIZES = "(max-width: 640px) 50vw, 300px";

/** Shared wrapper for every grid card. */
function CardShell({
    media,
    children,
}: {
    media: TMediaWithSearch;
    children: ReactNode;
}): JSX.Element {
    return (
        <LibraryDragDropSurface media={media} className="w-full min-w-0">
            {children}
        </LibraryDragDropSurface>
    );
}

/* ------------------------------------------------------- */
/* GENERIC CARD                                            */
/* ------------------------------------------------------- */

interface LibraryCardProps {
    media: TMediaWithSearch;
    location?: EMediaContextLocation;
    imageUrl: string;
    /** Width / height of a video cover; covers without it are square. */
    videoRatio?: number;
    badge: keyof Vocabulary;
    name: string;
    /** Optional node rendered inline to the right of the title. */
    titleSuffix?: ReactNode;
    subtitle?: ReactNode;
    href?: string;
    onClick?: (e: React.MouseEvent) => void;
    /** Applied to the outer link/div wrapper. */
    className?: string;
    /** Applied to an inner wrapper around image + name + subtitle (not children). */
    contentClassName?: string;
    /** Number of undownloaded items (shown as a small badge for albums/playlists). */
    undownloadedCount?: number;
    children?: ReactNode;
}

function LibraryCard({
    media,
    location = EMediaContextLocation.LIBRARY,
    imageUrl,
    videoRatio,
    badge,
    name,
    titleSuffix,
    subtitle,
    href,
    onClick,
    className = "",
    contentClassName,
    undownloadedCount,
    children,
}: LibraryCardProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const linkClass = `library-item play-target relative flex flex-col select-none transition-transform [-webkit-touch-callout:none] ${className}`;
    const isVideo = videoRatio !== undefined;
    const fallbackImage =
        media.type === "station"
            ? "/radio-placeholder.png"
            : media.type === "playlist"
              ? "/playlist-placeholder.png"
              : isVideo
                ? "/video-placeholder.png"
                : "/song-placeholder.png";
    const [failedImage, setFailedImage] = useState<string | null>(null);
    const sourceImage = imageUrl || fallbackImage;
    const cardImgSrc =
        sourceImage === failedImage ? fallbackImage : sourceImage;
    const { selectionMode, isSelected, toggleSelection } =
        useLibrarySelection();

    // Stations and artists cannot be packaged into a ZIP, so they keep
    // navigating normally and show no checkbox while selecting.
    const selectable = selectionMode && isZippable(media);

    const toggleSelectionHere = (): void => {
        if ("publicId" in media) toggleSelection(media);
    };

    const handleSelectionClick = (
        event: React.MouseEvent<HTMLElement>
    ): void => {
        if (!selectable) return;
        event.preventDefault();
        event.stopPropagation();
        toggleSelectionHere();
    };

    const handleSelectionKeyDown = (
        event: React.KeyboardEvent<HTMLElement>
    ): void => {
        if (!selectable) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        toggleSelectionHere();
    };

    const art = (
        <PlaybackArt
            id={media.publicId}
            video={isVideo}
            disabled={
                !!href ||
                selectable ||
                ((media.type === "video" || media.type === "song") &&
                    !media.downloaded)
            }
        >
            <div
                className="play-collection relative overflow-hidden rounded-md"
                style={isVideo ? { aspectRatio: videoRatio } : undefined}
            >
                {isVideo ? (
                    <Image
                        alt={name}
                        src={cardImgSrc}
                        fill
                        sizes={COVER_SIZES}
                        className="object-cover select-none"
                        onError={(): void => setFailedImage(sourceImage)}
                    />
                ) : (
                    <Image
                        alt={name}
                        src={cardImgSrc}
                        width={COVER_PX}
                        height={COVER_PX}
                        sizes={COVER_SIZES}
                        className="aspect-square w-full rounded-md object-cover select-none"
                        onError={(): void => setFailedImage(sourceImage)}
                    />
                )}
                <div className="absolute top-1 left-1 flex gap-1">
                    <span className="bg-backdrop/60 text-on-media rounded px-1 text-[10px] leading-4 font-semibold">
                        {$vocabulary[badge].toUpperCase()}
                    </span>
                    {undownloadedCount !== undefined &&
                        undownloadedCount > 0 && (
                            <span className="bg-backdrop/60 text-on-media flex items-center gap-0.5 rounded px-1 text-[10px] leading-4">
                                ↓{undownloadedCount}
                            </span>
                        )}
                </div>
            </div>
        </PlaybackArt>
    );
    const imageBlock = isVideo ? (
        <div
            className="library-video"
            style={{ "--video-ratio": videoRatio } as CSSProperties}
        >
            {art}
        </div>
    ) : (
        art
    );

    const titleBlock = (
        <div className="mt-1 flex min-w-0 items-center justify-center gap-1">
            <p className="truncate font-semibold">{name}</p>
            {titleSuffix}
        </div>
    );
    const subtitleBlock =
        subtitle !== undefined ? (
            typeof subtitle === "string" ? (
                <p className="text-muted-foreground truncate text-center text-sm">
                    {subtitle}
                </p>
            ) : (
                <div className="text-muted-foreground w-full min-w-0 text-center text-sm">
                    {subtitle}
                </div>
            )
        ) : undefined;
    const textBlock = (
        <>
            {titleBlock}
            {subtitleBlock}
        </>
    );

    const inner = contentClassName ? (
        <div className={contentClassName}>
            {imageBlock}
            {textBlock}
        </div>
    ) : (
        <>
            {imageBlock}
            {textBlock}
        </>
    );

    const selectionOverlay = selectable ? (
        <div
            role="checkbox"
            aria-checked={
                "publicId" in media &&
                media.publicId !== null &&
                isSelected(media.publicId)
            }
            aria-label={name}
            tabIndex={0}
            onClick={handleSelectionClick}
            onKeyDown={handleSelectionKeyDown}
            className="bg-backdrop/60 absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded"
        >
            {"publicId" in media &&
            media.publicId !== null &&
            isSelected(media.publicId) ? (
                <SquareCheck className="text-primary h-5 w-5" />
            ) : (
                <SquareDashed className="text-foreground-strong/80 h-5 w-5" />
            )}
        </div>
    ) : null;

    return (
        <CardShell media={media}>
            <MediaContextMenu media={media} location={location}>
                {href ? (
                    <div className={linkClass}>
                        <Link
                            href={href}
                            onClick={(event): void => {
                                if (selectable) {
                                    handleSelectionClick(event);
                                } else if (
                                    "publicId" in media &&
                                    media.publicId
                                ) {
                                    rockIt.webSocketManager.sendMediaClicked({
                                        mediaPublicId: media.publicId,
                                    });
                                }
                            }}
                        >
                            {imageBlock}
                            {titleBlock}
                            <div className="pointer-events-none">
                                {subtitleBlock}
                            </div>
                        </Link>
                        {!selectable &&
                            media.publicId &&
                            media.type !== "artist" && (
                                <CollectionPlay
                                    id={media.publicId}
                                    name={name}
                                />
                            )}
                        {selectionOverlay}
                        {children}
                    </div>
                ) : (
                    <div
                        className={`${linkClass} focus-visible:outline-primary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4`}
                        role="button"
                        data-library-drag-handle="true"
                        tabIndex={selectable ? -1 : 0}
                        onKeyDown={(event): void => {
                            if (
                                event.target === event.currentTarget &&
                                (event.key === "Enter" || event.key === " ")
                            ) {
                                event.preventDefault();
                                event.currentTarget.click();
                            }
                        }}
                        onClick={(event): void => {
                            if (selectable) {
                                handleSelectionClick(event);
                            } else if (!toggleCurrent(media.publicId)) {
                                onClick?.(event);
                            }
                        }}
                    >
                        {inner}
                        {selectionOverlay}
                        {children}
                    </div>
                )}
            </MediaContextMenu>
        </CardShell>
    );
}

/* ------------------------------------------------------- */
/* EXPORTED CARD COMPONENTS                                */
/* ------------------------------------------------------- */

export function PlaylistCard({
    playlist,
    location = EMediaContextLocation.LIBRARY,
}: {
    playlist: BasePlaylistWithoutMediasResponse;
    location?: EMediaContextLocation;
}): JSX.Element {
    return (
        <LibraryCard
            media={playlist}
            location={location}
            imageUrl={playlist.imageUrl}
            badge="PLAYLIST"
            name={playlist.name}
            subtitle={playlist.owner.name}
            href={playlist.url}
        />
    );
}

export function AlbumCard({
    album,
    location = EMediaContextLocation.LIBRARY,
}: {
    album: BaseAlbumWithoutSongsResponse;
    location?: EMediaContextLocation;
}): JSX.Element {
    return (
        <LibraryCard
            media={album}
            location={location}
            imageUrl={album.imageUrl}
            badge="ALBUM"
            name={album.name}
            subtitle={
                <Artists
                    align="center"
                    linkable={false}
                    artists={album.artists}
                    className="text-muted-foreground text-sm"
                />
            }
            href={album.url}
            undownloadedCount={album.undownloadedCount}
        />
    );
}

export function ArtistCard({
    artist,
    location,
}: {
    artist: BaseArtistResponse;
    location?: EMediaContextLocation;
}): JSX.Element {
    return (
        <LibraryCard
            media={artist}
            location={location}
            imageUrl={artist.imageUrl}
            badge="ARTIST"
            name={artist.name}
            href={artist.url}
        />
    );
}

export function VideoCard({
    video: _video,
    location = EMediaContextLocation.LIBRARY,
}: {
    video: BaseVideoResponse;
    location?: EMediaContextLocation;
}): JSX.Element {
    const $video = useMedia(_video);
    const openMenuRef = useRef<(x: number, y: number) => void>(undefined);
    const downloaded = !isDownloadable($video) || $video.downloaded;

    const handleClick = (e: React.MouseEvent): void => {
        if (!downloaded) {
            openMenuRef.current?.(e.clientX, e.clientY);
            return;
        }
        rockIt.queueManager.setMedia([$video], $video.publicId);
        rockIt.queueManager.moveToMedia($video.publicId);
        rockIt.mediaPlayerManager.play();
    };

    return (
        <LibraryCard
            media={$video}
            location={location}
            imageUrl={$video.imageUrl}
            videoRatio={videoAspectRatio($video)}
            badge="VIDEO"
            name={$video.name}
            subtitle={
                <Artists
                    align="center"
                    linkable={false}
                    artists={$video.artists}
                    className="text-muted-foreground text-sm"
                />
            }
            onClick={handleClick}
            className={!downloaded ? "opacity-50" : ""}
        />
    );
}

/** Square song card — used only inside the masonry "All" view. */
export function SongCard({
    song: _song,
    albumName,
    location = EMediaContextLocation.LIBRARY,
}: {
    song: BaseSongWithoutAlbumResponse;
    albumName?: string;
    location?: EMediaContextLocation;
}): JSX.Element {
    const $song = useMedia(_song);
    const openMenuRef = useRef<(x: number, y: number) => void>(undefined);
    const downloaded = !isDownloadable($song) || $song.downloaded;

    const handleClick = (e: React.MouseEvent): void => {
        if (!downloaded) {
            openMenuRef.current?.(e.clientX, e.clientY);
            return;
        }
        rockIt.queueManager.setMedia([$song], $song.publicId);
        rockIt.queueManager.moveToMedia($song.publicId);
        rockIt.mediaPlayerManager.play();
    };

    return (
        <LibraryCard
            media={$song}
            location={location}
            imageUrl={$song.imageUrl}
            badge="SONG"
            name={$song.name}
            titleSuffix={
                <OfflineIndicator
                    publicId={$song.publicId}
                    className="h-4 w-4 shrink-0"
                />
            }
            subtitle={
                <>
                    <Artists
                        align="center"
                        linkable={false}
                        artists={$song.artists}
                        className="text-muted-foreground text-sm"
                    />
                    {albumName && (
                        <p
                            className="text-muted-foreground truncate text-sm"
                            title={albumName}
                        >
                            {albumName}
                        </p>
                    )}
                </>
            }
            onClick={handleClick}
            contentClassName={!downloaded ? "opacity-50" : ""}
        >
            <DownloadStatusIcon
                stroke={0.8}
                publicId={$song.publicId}
                className="pointer-events-none absolute h-full w-full"
            />
        </LibraryCard>
    );
}

/** Square station card — used only inside the masonry "All" view. */
export function StationCard({
    station: _station,
    location = EMediaContextLocation.LIBRARY,
}: {
    station: BaseStationResponse;
    location?: EMediaContextLocation;
}): JSX.Element {
    const $vocabulary = useVocabulary();
    const $station = useMedia(_station);

    const handlePlay = (): void => {
        rockIt.queueManager.setMedia([$station], $station.publicId);
        rockIt.queueManager.moveToMedia($station.publicId);
        rockIt.mediaPlayerManager.play();
    };

    return (
        <LibraryCard
            media={$station}
            location={location}
            imageUrl={$station.imageUrl}
            badge="RADIO_STATION"
            name={$station.name}
            subtitle={$vocabulary.RADIO_STATION}
            onClick={handlePlay}
        />
    );
}
