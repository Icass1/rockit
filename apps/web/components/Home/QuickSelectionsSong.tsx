"use client";

import { useCallback, type JSX } from "react";
import Image from "next/image";
import { BaseSongWithAlbumResponse } from "@/dto";
import { EMediaContextLocation } from "@rockit/shared";
import { Download } from "lucide-react";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { OfflineIndicator } from "@/components/OfflineIndicator/OfflineIndicator";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

export default function QuickSelectionsSong({
    song,
    songs,
}: {
    song: BaseSongWithAlbumResponse;
    songs: BaseSongWithAlbumResponse[];
}): JSX.Element {
    const $song = useMedia(song);
    const $vocabulary = useVocabulary();

    const handleClick = useCallback((): void => {
        if (toggleCurrent($song.publicId)) return;
        void rockIt.queueManager.playRecommendedMediaAsync($song, songs);
    }, [$song, songs]);

    return (
        <MediaContextMenu
            media={$song}
            location={EMediaContextLocation.HOME}
            onPlay={handleClick}
        >
            <button
                type="button"
                className="play-target hover:bg-muted flex h-fit w-full cursor-pointer items-center gap-2 rounded-lg py-2 pr-1 text-left transition"
                onClick={handleClick}
            >
                <PlaybackArt
                    chip
                    id={$song.publicId}
                    disabled={!$song.downloaded}
                >
                    <Image
                        width={100}
                        height={100}
                        className="aspect-square h-12 min-h-12 w-12 min-w-12 rounded-sm object-cover"
                        src={$song.imageUrl || "/song-placeholder.png"}
                        alt={$vocabulary.COVER_OF.replace("{name}", $song.name)}
                    />
                </PlaybackArt>
                <div className="flex w-full min-w-0 flex-col justify-center">
                    <div className="flex items-center gap-1.5">
                        <span className="text-foreground-strong w-full min-w-0 truncate text-sm font-semibold">
                            {$song.name}
                        </span>
                        {!$song.downloaded && (
                            <Download
                                className="text-primary h-4 w-4 shrink-0"
                                aria-label={$vocabulary.CLICK_TO_DOWNLOAD}
                            />
                        )}
                        <OfflineIndicator
                            publicId={$song.publicId}
                            className="h-5 w-5"
                        />
                    </div>
                    <span className="text-muted-foreground w-full min-w-0 truncate text-xs">
                        {$song.artists[0]?.name ?? $vocabulary.UNKNOWN}
                    </span>
                </div>
            </button>
        </MediaContextMenu>
    );
}
