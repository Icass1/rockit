"use client";

import type { JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import type {
    BaseAlbumWithSongsResponse,
    BasePlaylistWithMediasResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseVideoResponse,
    MediaResponse,
} from "@/dto";
import { getMediaSubtitle, isList, isPlayable } from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";
import {
    CollectionPlay,
    PlaybackArt,
    toggleCurrent,
} from "@/components/ui/Playback/Playback";

type RecentlyClickedMedia =
    | BaseAlbumWithSongsResponse
    | BasePlaylistWithMediasResponse
    | BasePlaylistWithoutMediasResponse
    | BaseSongWithAlbumResponse
    | BaseVideoResponse;

export default function RecentlyClickedSection({
    items,
}: {
    items: MediaResponse["media"][];
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const lang = useLanguage();

    const mediaItems = items.filter(
        (item): item is RecentlyClickedMedia =>
            item.type === "album" ||
            item.type === "playlist" ||
            item.type === "song" ||
            item.type === "video"
    );
    if (mediaItems.length === 0) return null;

    return (
        <section className="home-section">
            <h2 className="home-heading">
                {vocabulary.MOBILE_RECENTLY_OPENED}
            </h2>
            <div className="scrollbar-hide flex snap-x gap-3 overflow-x-auto pb-2 md:gap-4">
                {mediaItems.map((media) => {
                    const content = (
                        <>
                            <div
                                className={
                                    isList(media)
                                        ? "play-collection overflow-hidden rounded-lg"
                                        : undefined
                                }
                            >
                                <PlaybackArt
                                    id={media.publicId}
                                    disabled={isList(media)}
                                    video={media.type === "video"}
                                >
                                    <Image
                                        src={media.imageUrl}
                                        alt={media.name}
                                        width={160}
                                        height={160}
                                        className="aspect-square w-full rounded-lg object-cover"
                                    />
                                </PlaybackArt>
                            </div>
                            <p className="mt-2 truncate text-sm font-semibold">
                                {media.name}
                            </p>
                            <p className="text-muted-foreground truncate text-xs">
                                {media.type === "playlist" ||
                                media.type === "album"
                                    ? (media.playableCount === 1
                                          ? vocabulary.HOME_MEDIA_COUNT_ONE
                                          : vocabulary.HOME_MEDIA_COUNT_OTHER
                                      ).replace(
                                          "{count}",
                                          (
                                              media.playableCount ?? 0
                                          ).toLocaleString(lang)
                                      )
                                    : getMediaSubtitle(media)}
                            </p>
                        </>
                    );

                    if (isList(media)) {
                        return (
                            <div
                                className="play-target relative w-36 flex-none snap-start md:w-40"
                                key={media.publicId}
                            >
                                <Link
                                    href={media.url}
                                    className="block"
                                    onClick={() =>
                                        rockIt.webSocketManager.sendMediaClicked(
                                            {
                                                mediaPublicId: media.publicId,
                                            }
                                        )
                                    }
                                >
                                    {content}
                                </Link>
                                <CollectionPlay
                                    id={media.publicId}
                                    name={media.name}
                                />
                            </div>
                        );
                    }

                    return (
                        <button
                            key={media.publicId}
                            type="button"
                            className="play-target w-36 flex-none snap-start text-left md:w-40"
                            onClick={() => {
                                rockIt.webSocketManager.sendMediaClicked({
                                    mediaPublicId: media.publicId,
                                });
                                if (
                                    toggleCurrent(media.publicId) ||
                                    !isPlayable(media)
                                )
                                    return;
                                rockIt.queueManager.setMedia([media], "");
                                rockIt.queueManager.moveToMedia(media.publicId);
                                rockIt.mediaPlayerManager.play();
                            }}
                        >
                            {content}
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
