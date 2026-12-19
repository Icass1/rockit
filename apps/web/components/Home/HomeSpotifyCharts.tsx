"use client";

import { useState, type JSX } from "react";
import type { SpotifyChartKey, SpotifyChartSummary } from "@/dto";
import { getMediaArtistsString, getSpotifyChartTitle } from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { ChartNoAxesColumn, Download, ExternalLink, Play } from "lucide-react";
import { Http } from "@/lib/api/browser";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

function ChartTracks({ chart }: { chart: SpotifyChartSummary }): JSX.Element {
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
                <a
                    className="text-muted-foreground hover:text-foreground-strong inline-flex items-center gap-1.5 py-2 text-sm"
                    href={chart.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                >
                    {vocabulary.HOME_CHART_OPEN_IN_SPOTIFY}
                    <ExternalLink className="size-3.5" aria-hidden />
                </a>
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

export default function HomeSpotifyCharts({
    charts,
}: {
    charts: SpotifyChartSummary[];
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const [selected, setSelected] = useState<SpotifyChartKey>();
    const chart = charts.find((entry) => entry.key === selected);
    if (!charts.length) return null;

    return (
        <section className="bg-foreground-strong/[0.04] mx-5 min-w-0 space-y-3 rounded-2xl px-4 py-4 sm:px-5 md:mx-12">
            <h2 className="text-xl font-semibold">{vocabulary.HOME_CHARTS}</h2>
            <div className="grid gap-2 sm:grid-cols-3">
                {charts.map((entry) => (
                    <button
                        key={entry.key}
                        type="button"
                        aria-expanded={entry.key === selected}
                        onClick={() =>
                            setSelected(
                                entry.key === selected ? undefined : entry.key
                            )
                        }
                        className="hover:bg-foreground-strong/10 aria-expanded:bg-foreground-strong/10 flex min-w-0 items-center gap-3 rounded-lg p-2 text-left text-sm font-semibold"
                    >
                        {entry.imageUrl ? (
                            <RecommendationArtwork
                                src={entry.imageUrl}
                                size={48}
                                className="size-12 shrink-0 rounded-md object-cover"
                            />
                        ) : (
                            <span className="bg-foreground-strong/10 text-muted-foreground grid size-12 shrink-0 place-items-center rounded-md">
                                <ChartNoAxesColumn
                                    className="size-5"
                                    aria-hidden
                                />
                            </span>
                        )}
                        {getSpotifyChartTitle(entry.key, vocabulary)}
                    </button>
                ))}
            </div>
            {chart && <ChartTracks key={chart.key} chart={chart} />}
        </section>
    );
}
