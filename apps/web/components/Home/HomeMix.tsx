"use client";

import type { JSX } from "react";
import {
    getDiscoverKey,
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { Download, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

export default function HomeMix({
    tracks,
}: {
    tracks: AutoplayRecommendation[];
}): JSX.Element {
    const vocabulary = useVocabulary();
    const available = tracks.some((entry) => getHomeMixTrack(entry).downloaded);
    const playLabel = tracks.every((entry) => getHomeMixTrack(entry).downloaded)
        ? vocabulary.PLAY
        : vocabulary.HOME_MIX_PLAY_AVAILABLE;

    return (
        <div className="space-y-3">
            {available && (
                <button
                    type="button"
                    className="bg-foreground-strong text-background inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium"
                    onClick={() =>
                        void rockIt.queueManager.playHomeMixAsync(tracks)
                    }
                >
                    <Play className="size-4 fill-current" aria-hidden />
                    {playLabel}
                </button>
            )}
            <div className="flex gap-3 overflow-x-auto pb-2">
                {tracks.map((entry) => {
                    const track = getHomeMixTrack(entry);
                    const artist = getMediaArtistsString(track);
                    const action = track.downloaded
                        ? vocabulary.PLAY
                        : vocabulary.DOWNLOAD;
                    return (
                        <button
                            key={
                                entry.kind === "discover"
                                    ? getDiscoverKey(entry.item)
                                    : entry.song.publicId
                            }
                            type="button"
                            title={`${action} · ${track.name}`}
                            aria-label={`${action} · ${track.name} · ${artist}`}
                            onClick={() =>
                                void rockIt.queueManager.playHomeMixAsync(
                                    tracks,
                                    entry
                                )
                            }
                            className="group w-28 shrink-0 rounded-md text-left sm:w-32"
                        >
                            <div className="relative">
                                <RecommendationArtwork
                                    src={track.imageUrl}
                                    size={160}
                                    className="aspect-square w-full rounded-md object-cover"
                                    alt=""
                                />
                                {!track.downloaded && (
                                    <span className="absolute right-1 bottom-1 grid size-7 place-items-center rounded-full bg-black/75 text-white">
                                        <Download
                                            className="size-3.5"
                                            aria-hidden
                                        />
                                    </span>
                                )}
                            </div>
                            <span className="mt-1.5 block truncate text-sm font-medium group-hover:underline">
                                {track.name}
                            </span>
                            <span className="text-muted-foreground block truncate text-xs">
                                {artist}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
