"use client";

import { type JSX, type ReactNode } from "react";
import Image from "next/image";
import { BaseArtistResponse } from "@/dto";
import { EMediaContextLocation } from "@rockit/shared";
import type { CollectionPager } from "@rockit/shared";
import { MoreHorizontal } from "lucide-react";
import {
    getAllPlayableMedia,
    getTotalDuration,
    TListMedia,
    TMedia,
} from "@/models/types/media";
import Artists from "@/components/Artists/Artists";
import DurationToggle from "@/components/DurationToggle";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import VirtualCollectionList from "@/components/RenderList/VirtualCollectionList";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

export default function RenderList({
    title,
    artists,
    image,
    media,
    listMedia,
    showMediaIndex,
    showMediaImage,
    listPublicId,
    coverOverlay,
    pager,
    total,
}: {
    title: string;
    artists: BaseArtistResponse[];
    image: string;
    media: TMedia[];
    listMedia: TListMedia;
    showMediaIndex: boolean;
    showMediaImage: boolean;
    listPublicId?: string;
    expandedByMediaId?: Record<string, boolean>;
    coverOverlay?: ReactNode;
    pager: CollectionPager;
    total?: number;
    offset?: number;
}): JSX.Element {
    const playableMedia = getAllPlayableMedia(media);

    const $vocabulary = useVocabulary();

    return (
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 md:h-[calc(100vh-12rem)] md:grid-cols-[1fr_2fr] md:gap-20 md:px-8">
            <div className="z-1 flex items-center justify-center">
                <div className="flex w-full min-w-0 flex-col gap-1">
                    {/* Blurred glow layer */}
                    <div className="play-target relative w-full max-w-64 md:max-w-none">
                        <Image
                            src={image}
                            alt=""
                            aria-hidden="true"
                            width={600}
                            height={600}
                            className="absolute inset-0 -z-10 scale-150 rounded-lg opacity-80 blur-[100px] saturate-150 select-none"
                        />
                        <div className="play-collection overflow-hidden rounded-lg">
                            <Image
                                src={image}
                                alt={title}
                                width={600}
                                height={600}
                                className="relative h-auto w-full rounded-lg select-none"
                            />
                            {coverOverlay && (
                                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                                    {coverOverlay}
                                </div>
                            )}
                        </div>
                        <CollectionPlay id={listPublicId} name={title} />
                    </div>
                    <div className="relative w-full px-2">
                        <h1 className="pt-2 pr-2 text-center text-2xl font-bold text-balance">
                            {title}
                        </h1>
                        {!pager.chartKey && (
                            <div className="absolute top-1/2 right-0 -translate-y-1/2">
                                <MediaContextMenu
                                    media={listMedia}
                                    location={EMediaContextLocation.PLAYLIST}
                                    openOnLeftClick
                                >
                                    <button
                                        type="button"
                                        aria-label={$vocabulary.MORE_OPTIONS}
                                        className="text-muted-foreground hover:bg-muted hover:text-foreground-strong flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors"
                                    >
                                        <MoreHorizontal className="h-5 w-5" />
                                    </button>
                                </MediaContextMenu>
                            </div>
                        )}
                    </div>
                    <Artists
                        artists={artists}
                        align="center"
                        multiline
                        className="text-muted-foreground text-lg font-semibold text-balance"
                    />
                    <p className="text-muted-foreground flex items-center justify-center gap-2 text-center font-semibold text-balance">
                        <span>
                            {((total ?? playableMedia.length) === 1
                                ? $vocabulary.COLLECTION_SONG_COUNT_ONE
                                : $vocabulary.COLLECTION_SONG_COUNT_OTHER
                            ).replace(
                                "{count}",
                                String(total ?? playableMedia.length)
                            )}
                        </span>
                        {!pager.chartKey && (
                            <DurationToggle
                                durationMs={getTotalDuration(media)}
                            />
                        )}
                    </p>
                </div>
            </div>
            <div className="scroll-on-hover z-1 md:overflow-y-auto md:pr-4">
                <div className="flex flex-col gap-2 py-4 md:py-16">
                    <VirtualCollectionList
                        pager={pager}
                        showMediaIndex={showMediaIndex}
                        showMediaImage={showMediaImage}
                        substractArtists={artists.map((artist) => artist.name)}
                    />
                    {!pager.chartKey && media.length === 0 && (
                        <p className="text-muted-foreground text-center text-lg font-semibold text-balance">
                            {$vocabulary.NO_MEDIA_FOUND}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}
