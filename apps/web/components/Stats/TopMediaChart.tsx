"use client";

import { JSX, useMemo, useState } from "react";
import Link from "next/link";
import type { StatsRankedItemResponse } from "@/dto";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import {
    CollectionPlay,
    PlaybackArt,
    toggleCurrent,
} from "@/components/ui/Playback/Playback";

interface TopMediaChartProps {
    title: string;
    items: StatsRankedItemResponse[];
    onPlay?: (item: StatsRankedItemResponse) => void;
}

function formatDuration(ms: number): string {
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export default function TopMediaChart({
    title,
    items,
    onPlay,
}: TopMediaChartProps): JSX.Element {
    const vocabulary = useVocabulary();

    const [expanded, setExpanded] = useState(false);
    const ranked = useMemo(
        () => [...items].sort((a, b) => b.value - a.value),
        [items]
    );
    const visible = expanded ? ranked : ranked.slice(0, 10);
    const max = ranked[0]?.value ?? 1;

    return (
        <section className="border-foreground-strong/7 bg-background/60 rounded-3xl border p-5 md:p-6">
            <div className="mb-6 flex items-end justify-between gap-4">
                <div>
                    <p className="text-primary text-[10px] font-semibold tracking-[0.22em] uppercase">
                        {expanded && ranked.length > 10
                            ? vocabulary.STATS_LEADERBOARDS
                            : vocabulary.STATS_TOP_TEN}
                    </p>
                    <h3 className="text-foreground-strong mt-1 text-xl font-bold">
                        {title}
                    </h3>
                </div>
                <p className="text-disabled-foreground text-xs">
                    {vocabulary.STATS_BY_TIME}
                </p>
            </div>
            {ranked.length === 0 ? (
                <div className="text-disabled-foreground flex h-64 items-center justify-center text-sm">
                    {vocabulary.STATS_PERIOD_EMPTY}
                </div>
            ) : (
                <div className="space-y-2.5">
                    {visible.map((item, index) => {
                        const body = (
                            <>
                                <div
                                    className="from-primary/15 absolute inset-y-0 left-0 rounded-xl bg-linear-to-r to-transparent transition-all duration-700"
                                    style={{
                                        width: `${(item.value / max) * 100}%`,
                                    }}
                                />
                                <span className="text-disabled-foreground relative w-5 text-center text-xs font-bold tabular-nums">
                                    {index + 1}
                                </span>
                                <div className="bg-muted relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                                    <PlaybackArt
                                        chip
                                        id={item.publicId}
                                        disabled={!onPlay}
                                        className="size-full"
                                    >
                                        {item.imageUrl && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={item.imageUrl}
                                                alt=""
                                                className="h-full w-full object-cover"
                                            />
                                        )}
                                    </PlaybackArt>
                                </div>
                                <div className="relative min-w-0 flex-1">
                                    <p
                                        className={`text-foreground-strong truncate font-semibold ${
                                            item.subtitle
                                                ? "text-sm"
                                                : "text-base"
                                        }`}
                                    >
                                        {item.name}
                                    </p>
                                    {item.subtitle && (
                                        <p className="text-subtle-foreground truncate text-xs">
                                            {item.subtitle}
                                        </p>
                                    )}
                                </div>
                                <span className="text-muted-foreground relative text-xs font-semibold tabular-nums">
                                    {formatDuration(item.value)}
                                </span>
                            </>
                        );
                        const className =
                            "play-target group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border border-transparent bg-foreground-strong/3 px-3 py-2 text-left transition-colors hover:border-foreground-strong/10 hover:bg-foreground-strong/6";
                        return onPlay ? (
                            <button
                                key={item.publicId}
                                type="button"
                                onClick={() => {
                                    if (!toggleCurrent(item.publicId))
                                        onPlay(item);
                                }}
                                className={className}
                            >
                                {body}
                            </button>
                        ) : (
                            <div
                                key={item.publicId}
                                className="play-target play-reveal flex min-w-0 items-center gap-2"
                            >
                                <Link href={item.href} className={className}>
                                    {body}
                                </Link>
                                {item.href.startsWith("/album/") && (
                                    <CollectionPlay
                                        chip
                                        id={item.publicId}
                                        name={item.name}
                                    />
                                )}
                            </div>
                        );
                    })}
                    {ranked.length > 10 && (
                        <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpanded((value) => !value)}
                            className="text-muted-foreground hover:text-foreground-strong w-full py-3 text-sm font-medium"
                        >
                            {expanded
                                ? vocabulary.STATS_SHOW_LESS
                                : vocabulary.STATS_SHOW_MORE}
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}
