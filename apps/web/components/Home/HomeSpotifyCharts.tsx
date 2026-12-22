"use client";

import { type JSX } from "react";
import type { SpotifyChartSummary } from "@/dto";
import { getMediaArtistsString } from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Download, Play } from "lucide-react";
import { Http } from "@/lib/api/browser";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

export default function ChartTracks({
    chart,
}: {
    chart: SpotifyChartSummary;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const { data, loading, error, refresh } = useAsyncResource(async () => {
        const response = await Http.getSpotifyChart(chart.key);
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    }, chart.key);
    const hasPlayable = Boolean(data?.songs.length);
    const playLabel = hasPlayable
        ? data && data.songs.length === data.tracks.length
            ? vocabulary.PLAY
            : vocabulary.HOME_MIX_PLAY_AVAILABLE
        : vocabulary.HOME_CHART_DOWNLOAD_FIRST;
    const PlayIcon = hasPlayable ? Play : Download;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
                {data && data.tracks.length > 0 && (
                    <button
                        type="button"
                        className="bg-foreground-strong text-background inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium"
                        onClick={() =>
                            void rockIt.queueManager.playSpotifyChartAsync(data)
                        }
                    >
                        <PlayIcon className="size-4" aria-hidden />
                        {playLabel}
                    </button>
                )}
            </div>
            {loading ? (
                <p role="status" className="text-muted-foreground text-sm">
                    {vocabulary.HOME_CHART_LOADING}
                </p>
            ) : error || !data?.tracks.length ? (
                <p role="status" className="text-muted-foreground text-sm">
                    {vocabulary.HOME_CHART_UNAVAILABLE}{" "}
                    <button
                        type="button"
                        className="underline"
                        onClick={() => void refresh()}
                    >
                        {vocabulary.RETRY}
                    </button>
                </p>
            ) : (
                <div className="flex gap-3 overflow-x-auto px-1 pb-2">
                    {data.tracks.map((track, index) => {
                        const artist = getMediaArtistsString(track);
                        const action = track.downloaded
                            ? vocabulary.PLAY
                            : vocabulary.DOWNLOAD;
                        const Icon = track.downloaded ? Play : Download;
                        return (
                            <button
                                key={track.providerUrl}
                                type="button"
                                aria-label={`${action} · ${track.name} · ${artist}`}
                                onClick={() =>
                                    void rockIt.queueManager.playSpotifyChartAsync(
                                        data,
                                        track
                                    )
                                }
                                className="group w-28 shrink-0 rounded-md text-left sm:w-32"
                            >
                                <span className="relative block">
                                    <RecommendationArtwork
                                        src={track.imageUrl}
                                        size={144}
                                        className="aspect-square w-full rounded-md object-cover"
                                    />
                                    {chart.key !== "new-music-spain" && (
                                        <span className="absolute top-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white">
                                            {index + 1}
                                        </span>
                                    )}
                                    <span className="absolute right-1 bottom-1 grid size-7 place-items-center rounded-full bg-black/75 text-white">
                                        <Icon
                                            className="size-3.5"
                                            aria-hidden
                                        />
                                    </span>
                                </span>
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
            )}
        </div>
    );
}
