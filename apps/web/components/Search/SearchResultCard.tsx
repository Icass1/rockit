"use client";

import { useEffect, useRef, type JSX, type ReactNode } from "react";
import Link from "next/link";
import { useStore } from "@nanostores/react";
import {
    EMediaContextLocation,
    getSearchCollectionPath,
    getSearchPlaybackId,
    type BaseSearchResultsItem,
} from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import ProviderTag from "@/components/ProviderTag/ProviderTag";
import {
    CollectionPlay,
    toggleCurrent,
} from "@/components/ui/Playback/Playback";

export default function SearchResultCard({
    media,
    children,
    featured = false,
}: {
    media: BaseSearchResultsItem;
    children: ReactNode;
    featured?: boolean;
}): JSX.Element {
    useStore(rockIt.searchManager.resultsAtom);
    const sources = rockIt.searchManager.getSources(media);
    const collectionPath = getSearchCollectionPath(media);
    const playing = useRef(false);
    const cancelPreview = useRef<(() => void) | undefined>(undefined);
    const previewable = media.type === "song" && !getSearchPlaybackId(media);
    useEffect(
        () => () => cancelPreview.current?.(),
        [media.providerUrl, previewable]
    );
    const id = getSearchPlaybackId(media);
    const canPlay = Boolean(id);
    const play = async (): Promise<void> => {
        if (!id || playing.current || toggleCurrent(id)) return;
        playing.current = true;
        try {
            if (media.type === "radio")
                await rockIt.stationManager.playStationByPublicId(id);
            else if (media.type === "video" && media.publicId) {
                const result = await rockIt.mediaManager.getMedia(
                    media.publicId
                );
                if (!result.isOk()) {
                    rockIt.notificationManager.notifyError(result.message);
                    return;
                }
                const video = result.result.media;
                if (video.type === "video") {
                    rockIt.queueManager.setMedia([video], video.publicId);
                    rockIt.queueManager.moveToMedia(video.publicId);
                    rockIt.mediaPlayerManager.play();
                }
            } else await rockIt.searchManager.playDownloadedSong(media);
        } finally {
            playing.current = false;
        }
    };
    const card = (
        <div
            onPointerEnter={(event) => {
                if (previewable && event.pointerType === "mouse")
                    cancelPreview.current = rockIt.searchManager.preview.hover(
                        event.currentTarget,
                        sources
                    );
            }}
            onPointerLeave={() => cancelPreview.current?.()}
            onPointerDownCapture={() => cancelPreview.current?.()}
            onPointerCancel={() => cancelPreview.current?.()}
            role={canPlay ? "button" : undefined}
            tabIndex={canPlay ? 0 : undefined}
            onKeyDown={
                canPlay
                    ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              void play();
                          }
                      }
                    : undefined
            }
            onClick={canPlay ? play : undefined}
            className={
                featured
                    ? "bg-muted/50 hover:bg-muted w-full max-w-xl rounded-2xl p-5 transition-colors md:p-6"
                    : media.type === "video"
                      ? "w-64 shrink-0 md:w-80"
                      : "w-36 shrink-0 md:w-48"
            }
        >
            {children}
            <div className="text-foreground mt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                {sources.map((source) => (
                    <div
                        key={source.providerUrl}
                        role="img"
                        title={source.provider}
                        aria-label={source.provider}
                        className="bg-muted max-w-full rounded-full px-2 py-1"
                    >
                        <ProviderTag name={source.provider} iconOnly />
                    </div>
                ))}
            </div>
        </div>
    );
    return (
        <MediaContextMenu
            media={media}
            sources={sources}
            location={EMediaContextLocation.SEARCH}
            openOnLeftClick={
                !collectionPath && !canPlay && media.type !== "radio"
            }
        >
            <div
                className={
                    featured && collectionPath
                        ? "play-target relative flex max-w-xl items-center gap-2"
                        : "play-target relative w-fit max-w-full"
                }
            >
                {collectionPath ? (
                    <>
                        <Link
                            href={collectionPath}
                            prefetch={false}
                            className="focus-visible:outline-ring block rounded-lg focus-visible:outline-2"
                        >
                            {card}
                        </Link>
                        <CollectionPlay
                            id={
                                media.publicId ||
                                collectionPath.split("/").pop()
                            }
                            name={media.name}
                            chip={featured}
                        />
                    </>
                ) : (
                    card
                )}
            </div>
        </MediaContextMenu>
    );
}
