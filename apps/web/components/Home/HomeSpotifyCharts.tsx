"use client";

import { useState, type JSX } from "react";
import type { SpotifyChartKey } from "@/dto";
import { getMediaArtistsString, getSpotifyChartTitle } from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Download, LoaderCircle, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

export default function ChartTracks({
    chart,
}: {
    chart: SpotifyChartKey;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const [attempt, setAttempt] = useState(0);
    const { data, loading, error } = useAsyncResource(async () => {
        const response = await rockIt.queueManager.loadSpotifyChart(
            chart,
            attempt > 0
        );
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    }, chart + attempt);
    const hasPlayable = Boolean(data?.songs.length);
    const playLabel = hasPlayable
        ? data && data.songs.length === data.tracks.length
            ? vocabulary.PLAY
            : vocabulary.HOME_MIX_PLAY_AVAILABLE
        : vocabulary.HOME_CHART_DOWNLOAD_FIRST;
    const PlayIcon = hasPlayable ? Play : Download;

    return (
        <section className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:px-8">
            <header className="flex items-center gap-5">
                <div className="w-28 shrink-0 md:w-48">
                    <FeaturedArtwork
                        kind={chart}
                        size={160}
                        fluid
                        caption={
                            chart === "new-music-spain"
                                ? undefined
                                : vocabulary.HOME_CHART_TOP_50
                        }
                    />
                </div>
                <div className="space-y-4">
                    <h1 className="text-2xl font-bold md:text-5xl">
                        {getSpotifyChartTitle(chart, vocabulary)}
                    </h1>
                    <div className="flex flex-wrap items-center gap-3">
                        {data && data.tracks.length > 0 && (
                            <button
                                type="button"
                                className="bg-foreground-strong text-background inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium"
                                onClick={() =>
                                    void rockIt.queueManager.playSpotifyChartAsync(
                                        data
                                    )
                                }
                            >
                                <PlayIcon className="size-4" aria-hidden />
                                {playLabel}
                            </button>
                        )}
                    </div>
                </div>
            </header>
            {loading ? (
                <p role="status" className="text-muted-foreground text-sm">
                    <LoaderCircle
                        aria-hidden
                        className="mr-2 inline size-5 motion-safe:animate-spin"
                    />
                    {vocabulary.HOME_CHART_LOADING}
                </p>
            ) : error || !data?.tracks.length ? (
                <p role="status" className="text-muted-foreground text-sm">
                    {vocabulary.HOME_CHART_UNAVAILABLE}{" "}
                    <button
                        type="button"
                        className="underline"
                        onClick={() => setAttempt((value) => value + 1)}
                    >
                        {vocabulary.RETRY}
                    </button>
                </p>
            ) : (
                <div className="space-y-1">
                    {data.tracks.map((track, index) => {
                        const artist = getMediaArtistsString(track);
                        const action = track.downloaded
                            ? vocabulary.PLAY
                            : vocabulary.DOWNLOAD;

                        return (
                            <button
                                key={track.providerUrl}
                                type="button"
                                aria-label={`${action} · ${track.name} · ${artist}`}
                                onClick={() =>
                                    toggleCurrent(track.publicId) ||
                                    void rockIt.queueManager.playSpotifyChartAsync(
                                        data,
                                        track
                                    )
                                }
                                className="play-target group hover:bg-muted flex w-full items-center gap-3 rounded-lg p-2 text-left"
                            >
                                <span className="text-muted-foreground w-7 text-center text-sm tabular-nums">
                                    {index + 1}
                                </span>
                                <span className="block size-12 shrink-0">
                                    <PlaybackArt
                                        chip
                                        id={track.publicId}
                                        download={!track.downloaded}
                                    >
                                        <RecommendationArtwork
                                            src={track.imageUrl}
                                            size={144}
                                            className="aspect-square w-full rounded-md object-cover"
                                        />
                                    </PlaybackArt>
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium group-hover:underline">
                                        {track.name}
                                    </span>
                                    <span className="text-muted-foreground block truncate text-xs">
                                        {artist}
                                    </span>
                                </span>
                                {!track.downloaded && (
                                    <Download
                                        aria-hidden
                                        className="size-4 shrink-0"
                                    />
                                )}
                            </button>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
