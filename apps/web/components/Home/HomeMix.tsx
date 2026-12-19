"use client";

import type { JSX } from "react";
import Image from "next/image";
import {
    getDiscoverKey,
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
    type HomeMixPeriod,
} from "@rockit/shared";
import dailyMixArtwork from "@rockit/ui/assets/home-mixes/daily.webp";
import weeklyMixArtwork from "@rockit/ui/assets/home-mixes/weekly.webp";
import { Download, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

const mixArtwork = { daily: dailyMixArtwork, weekly: weeklyMixArtwork };

export default function HomeMix({
    period,
    title,
    provider,
    tracks,
}: {
    period: HomeMixPeriod;
    title: string;
    provider: string | null;
    tracks: AutoplayRecommendation[];
}): JSX.Element {
    const vocabulary = useVocabulary();
    const available = tracks.some((entry) => getHomeMixTrack(entry).downloaded);
    const playLabel = tracks.every((entry) => getHomeMixTrack(entry).downloaded)
        ? vocabulary.PLAY
        : vocabulary.HOME_MIX_PLAY_AVAILABLE;

    return (
        <section
            aria-label={title}
            className="bg-foreground-strong/[0.04] min-w-0 rounded-2xl px-4 py-4 sm:px-5"
        >
            <div className="mb-3 flex items-center gap-3">
                <div className="relative size-20 shrink-0 overflow-hidden rounded-lg">
                    <Image
                        src={mixArtwork[period]}
                        alt=""
                        fill
                        sizes="80px"
                        className="object-cover"
                    />
                    <Image
                        src="/logo-192.png"
                        alt=""
                        width={20}
                        height={20}
                        className="absolute bottom-1 left-1"
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <h2 className="text-xl font-semibold">{title}</h2>
                    {provider && (
                        <p className="text-muted-foreground text-xs">
                            {vocabulary.PLAYER_DISCOVER_TITLE} · {provider}
                        </p>
                    )}
                </div>
                {available && (
                    <button
                        type="button"
                        title={playLabel}
                        aria-label={`${title} · ${playLabel}`}
                        className="bg-foreground-strong text-background hover:bg-foreground-strong/85 grid size-10 shrink-0 place-items-center rounded-full transition"
                        onClick={() =>
                            void rockIt.queueManager.playHomeMixAsync(tracks)
                        }
                    >
                        <Play className="size-4 fill-current" aria-hidden />
                    </button>
                )}
            </div>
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
        </section>
    );
}
