"use client";

import type { JSX } from "react";
import {
    getMediaArtistsString,
    type BaseSearchResultsItem,
} from "@rockit/shared";
import { Download } from "lucide-react";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";
import { PlaybackArt } from "@/components/ui/Playback/Playback";

export default function RecommendationChip({
    track,
    onClick,
}: {
    track: BaseSearchResultsItem;
    onClick: () => void;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const action = track.downloaded ? vocabulary.PLAY : vocabulary.DOWNLOAD;

    return (
        <button
            type="button"
            className="play-target group hover:bg-muted flex w-full min-w-0 items-center gap-2 rounded-lg py-2 pr-1 text-left"
            title={`${action} · ${track.name}`}
            onClick={onClick}
        >
            <PlaybackArt chip id={track.publicId} disabled={!track.downloaded}>
                <RecommendationArtwork
                    src={track.imageUrl}
                    size={56}
                    className="size-12 shrink-0 rounded-md object-cover"
                />
            </PlaybackArt>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold">
                    {track.name}
                </span>
                <span className="text-muted-foreground truncate text-xs">
                    {getMediaArtistsString(track)}
                </span>
            </span>
            {!track.downloaded && (
                <Download
                    className="text-muted-foreground size-3.5 shrink-0"
                    aria-label={action}
                />
            )}
        </button>
    );
}
