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
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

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
        if (toggleCurrent($song.publicId)) return;
        const playableSongs = songs.filter(isSongWithAlbum);
        if (playableSongs.length > 0) {
            rockIt.queueManager.setMedia(playableSongs, "");
            rockIt.queueManager.moveToMedia($song.publicId);
            rockIt.mediaPlayerManager.play();
        }
    };

    return (
        <div
            className={`${className ?? "w-40 md:w-48"} play-target flex-none cursor-pointer`}
        >
            <MediaContextMenu
                media={$song}
                location={EMediaContextLocation.HOME}
                onPlay={handleClick}
            >
                <div onClick={handleClick}>
                    <div className="relative">
                        <PlaybackArt id={$song.publicId}>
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
                        </PlaybackArt>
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
