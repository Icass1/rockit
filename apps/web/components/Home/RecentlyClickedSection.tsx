"use client";

import type { JSX } from "react";
import Image from "next/image";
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
import Link from "@/components/Device/AppLink";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";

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
                            <Image
                                src={media.imageUrl}
                                alt={media.name}
                                width={160}
                                height={160}
                                className="aspect-square w-full rounded-lg object-cover"
                            />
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
                            <Link
                                key={media.publicId}
                                href={media.url}
                                className="w-36 flex-none snap-start md:w-40"
                                onClick={() =>
                                    rockIt.webSocketManager.sendMediaClicked({
                                        mediaPublicId: media.publicId,
                                    })
                                }
                            >
                                {content}
                            </Link>
                        );
                    }

                    return (
                        <button
                            key={media.publicId}
                            type="button"
                            className="w-36 flex-none snap-start text-left md:w-40"
                            onClick={() => {
                                rockIt.webSocketManager.sendMediaClicked({
                                    mediaPublicId: media.publicId,
                                });
                                if (!isPlayable(media)) return;
                                void rockIt.queueManager.startQueue({
                                    source: "media",
                                    media: [media],
                                    listPublicId: "",
                                    startPublicId: media.publicId,
                                });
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
