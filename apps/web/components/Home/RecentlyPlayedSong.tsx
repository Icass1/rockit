"use client";

import { JSX } from "react";
import Image from "next/image";
import { BaseSongWithAlbumResponse } from "@/dto";
import { EMediaContextLocation } from "@rockit/shared";
import { isSongWithAlbum } from "@/models/types/media";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { OfflineIndicator } from "@/components/OfflineIndicator/OfflineIndicator";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function RecentlyPlayedSong({
    song,
    songs,
    className,
}: {
    song: BaseSongWithAlbumResponse;
    songs: BaseSongWithAlbumResponse[];
    className?: string;
}): JSX.Element {
    const $song = useMedia(song);
    const $vocabulary = useVocabulary();

    const handleClick = (): void => {
        // Set the queue with all songs
        const playableSongs = songs.filter(isSongWithAlbum);
        if (playableSongs.length > 0) {
            void rockIt.queueManager.startQueue({
                source: "media",
                media: playableSongs,
                listPublicId: "",
                startPublicId: $song.publicId,
            });
        }
    };

    return (
        <div
            className={`${className ?? "w-40 md:w-48"} flex-none cursor-pointer transition md:hover:scale-105`}
        >
            <MediaContextMenu
                media={$song}
                location={EMediaContextLocation.HOME}
                onPlay={handleClick}
            >
                <div onClick={handleClick}>
                    <div className="relative">
                        <Image
                            width={400}
                            height={400}
                            className="aspect-square w-full rounded-lg object-cover"
                            src={$song.imageUrl}
                            alt={$vocabulary.COVER_OF.replace(
                                "{name}",
                                $song.name
                            )}
                        />
                        <OfflineIndicator
                            publicId={$song.publicId}
                            className="drop-shadow-player-icon absolute top-1 right-1 h-5 w-5"
                        />
                    </div>
                    <span className="mt-2 block truncate text-center font-semibold hover:underline">
                        {$song.name}
                    </span>
                    <span className="text-muted-foreground block truncate text-center text-sm">
                        {$song.artists[0]?.name ?? $vocabulary.UNKNOWN}
                    </span>
                </div>
            </MediaContextMenu>
        </div>
    );
}
