"use client";

import type { JSX } from "react";
import { useEffect, useState } from "react";
import Image from "next/image";
import { EMediaContextLocation, isStation } from "@rockit/shared";
import type { BaseStationResponse } from "@rockit/shared";
import { ExplicitBadge } from "@rockit/ui";
import {
    EllipsisVertical,
    Pause,
    PauseIcon,
    Play,
    PlayIcon,
} from "lucide-react";
import {
    getMediaAlbum,
    getMediaArtists,
    TPlayableMedia,
} from "@/models/types/media";
import { useCurrentMedia, usePlaybackStore } from "@/hooks/usePlaybackStore";
import { resolveOfflineCoverUrl } from "@/lib/offline/store";
import Artists from "@/components/Artists/Artists";
import Link from "@/components/Device/AppLink";
import LikeButton from "@/components/LikeButton/LikeButton";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { usePlaybackServices } from "@/components/providers/PlaybackProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

function CurrentMediaOptions({
    media,
}: {
    media: TPlayableMedia;
}): JSX.Element {
    const vocabulary = useVocabulary();
    return (
        <MediaContextMenu
            key={media.publicId}
            media={media}
            location={EMediaContextLocation.QUEUE}
            openOnLeftClick
            triggerClassName="shrink-0"
            showTimestampCopyLink
        >
            <button
                type="button"
                aria-label={vocabulary.MORE_OPTIONS}
                title={vocabulary.MORE_OPTIONS}
                className="text-muted-foreground hover:text-foreground-strong focus-visible:outline-primary flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2"
            >
                <EllipsisVertical className="h-5 w-5" aria-hidden />
            </button>
        </MediaContextMenu>
    );
}

function FooterLeftForMedia({
    currentMedia,
}: {
    currentMedia: TPlayableMedia;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const { mediaPlayerManager, playerUIManager } = usePlaybackServices();
    const $playing = usePlaybackStore(mediaPlayerManager.playingAtom, false);
    const [offlineCover, setOfflineCover] = useState<{
        publicId: string;
        url: string;
    } | null>(null);

    useEffect((): (() => void) => {
        let cancelled = false;
        resolveOfflineCoverUrl(currentMedia.publicId).then((url) => {
            if (!cancelled && url)
                setOfflineCover({
                    publicId: currentMedia.publicId,
                    url,
                });
        });
        return (): void => {
            cancelled = true;
        };
    }, [currentMedia.publicId]);

    const coverSrc =
        offlineCover?.publicId === currentMedia.publicId
            ? offlineCover.url
            : currentMedia.imageUrl;

    const album = getMediaAlbum(currentMedia);

    return (
        <div className="grid w-1/3 max-w-full min-w-0 grid-cols-[min-content_minmax(0,1fr)] items-center gap-x-2 pr-2 md:gap-x-4">
            {/* Album cover */}
            <div
                className="group relative h-9 w-9 cursor-pointer rounded-md md:h-16 md:w-16"
                onClick={(): void =>
                    mediaPlayerManager.togglePlayPauseOrSetMedia()
                }
            >
                <Image
                    width={64}
                    height={64}
                    src={coverSrc}
                    alt={vocabulary.COVER_OF.replace(
                        "{name}",
                        currentMedia.name
                    )}
                    className="absolute h-9 w-9 rounded-md object-cover transition duration-300 select-none group-hover:brightness-50 md:h-16 md:w-16"
                />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
                    {$playing ? (
                        <Pause className="text-foreground-strong h-6 w-6 fill-current md:h-8 md:w-8" />
                    ) : (
                        <Play className="text-foreground-strong h-6 w-6 fill-current md:h-8 md:w-8" />
                    )}
                </div>
            </div>

            {/* Media info */}
            <div className="group/left relative h-full w-full max-w-full min-w-0 overflow-hidden">
                <div className="relative top-1/2 flex -translate-y-1/2 flex-row items-center gap-x-5 pr-3">
                    <div className="flex min-w-0 flex-col">
                        <span className="flex w-full max-w-full min-w-0 items-center gap-3 font-semibold">
                            <span className="truncate">
                                {currentMedia.name}
                            </span>
                            <ExplicitBadge
                                explicit={
                                    currentMedia.type === "song"
                                        ? currentMedia.explicit
                                        : null
                                }
                                label={vocabulary.CONTENT_RATING_EXPLICIT}
                            />
                        </span>
                        <div className="text-muted-foreground flex w-full flex-row gap-x-1 text-sm">
                            <div className="truncate">
                                <Artists
                                    artists={
                                        getMediaArtists(currentMedia) ?? []
                                    }
                                />
                            </div>
                            {album && (
                                <>
                                    <span className="hidden select-none md:block">
                                        •
                                    </span>
                                    <Link
                                        href={album.url}
                                        prefetch={false}
                                        onClick={(): void =>
                                            playerUIManager.hide()
                                        }
                                        className="hidden truncate md:inline-block md:hover:underline"
                                    >
                                        {album.name}
                                    </Link>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center">
                        <LikeButton mediaPublicId={currentMedia.publicId} />
                        <CurrentMediaOptions media={currentMedia} />
                    </div>
                </div>
            </div>
        </div>
    );
}

function FooterLeftForStation({
    currentStation,
}: {
    currentStation: BaseStationResponse;
}): JSX.Element {
    const { mediaPlayerManager } = usePlaybackServices();
    const $playing = usePlaybackStore(mediaPlayerManager.playingAtom, false);
    const vocabulary = useVocabulary();
    const [failedCover, setFailedCover] = useState<string | null>(null);

    return (
        <div className="flex w-full max-w-full min-w-0 items-center gap-x-2 md:w-1/3 md:gap-x-4">
            <button
                aria-label={$playing ? vocabulary.PAUSE : vocabulary.PLAY}
                onClick={(): void => mediaPlayerManager.togglePlayPause()}
                className="group relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-md md:h-16 md:w-16"
            >
                <Image
                    width={64}
                    height={64}
                    src={
                        failedCover === currentStation.imageUrl
                            ? "/radio-placeholder.png"
                            : currentStation.imageUrl ||
                              "/radio-placeholder.png"
                    }
                    onError={(): void =>
                        setFailedCover(currentStation.imageUrl)
                    }
                    unoptimized
                    alt={currentStation.name}
                    className="absolute inset-0 h-full w-full object-cover"
                />
                <span className="bg-backdrop/30 absolute inset-0 flex items-center justify-center">
                    {$playing ? (
                        <PauseIcon className="text-foreground-strong h-5 w-5" />
                    ) : (
                        <PlayIcon className="text-foreground-strong h-5 w-5" />
                    )}
                </span>
            </button>

            <div className="flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-1 truncate font-semibold">
                    {currentStation.name}
                </span>
                <span className="text-muted-foreground text-sm">
                    {currentStation.country}
                </span>
            </div>
            <CurrentMediaOptions media={currentStation} />
        </div>
    );
}

export default function FooterLeft(): JSX.Element {
    const $currentMedia = useCurrentMedia();
    const $vocabulary = useVocabulary();

    if ($currentMedia) {
        if (isStation($currentMedia)) {
            return <FooterLeftForStation currentStation={$currentMedia} />;
        }
        return <FooterLeftForMedia currentMedia={$currentMedia} />;
    }

    return (
        <div className="text-muted-foreground flex w-full max-w-full min-w-0 items-center gap-x-4 text-sm md:w-1/3">
            {$vocabulary.NO_MEDIA_PLAYING}
        </div>
    );
}
