"use client";

import { useEffect, useState, type JSX, type ReactNode } from "react";
import Link from "next/link";
import type { SpotifyChartKey } from "@rockit/shared";
import { LoaderCircle } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

export default function ChartLink({
    chart,
    title,
    className,
    children,
}: {
    chart: SpotifyChartKey;
    title: string;
    className: string;
    children: ReactNode;
}): JSX.Element {
    const v = useVocabulary();
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    const [pending, setPending] = useState(false);
    const [playingRequest, setPlayingRequest] = useState(false);
    const active = hover || focus;
    useEffect(() => {
        if (!active) return;
        let current = true;
        const timer = setTimeout(() => {
            setPending(true);
            const finish = (): void => {
                if (current) setPending(false);
            };
            void rockIt.queueManager
                .loadSpotifyChart(chart)
                .then(finish, finish);
        }, 220);
        return () => {
            current = false;
            clearTimeout(timer);
            setPending(false);
        };
    }, [active, chart]);
    const busy = pending || playingRequest;
    return (
        <div
            className={className}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            onFocus={() => setFocus(true)}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget))
                    setFocus(false);
            }}
        >
            <Link
                href={`/playlist/chart/${chart}`}
                prefetch={false}
                title={title}
                aria-busy={busy}
                className="focus-visible:outline-ring block rounded-lg focus-visible:outline-2"
            >
                {children}
                {busy && (
                    <span
                        role="status"
                        aria-label={v.HOME_CHART_LOADING}
                        className="pointer-events-none absolute inset-x-0 top-0 grid aspect-square place-items-center rounded-lg bg-black/45 text-white"
                    >
                        <LoaderCircle
                            aria-hidden
                            className="size-7 animate-spin"
                        />
                    </span>
                )}
            </Link>
            <CollectionPlay
                name={title}
                onPlay={() => {
                    if (playingRequest) return;
                    setPlayingRequest(true);
                    void rockIt.queueManager
                        .playHomeCollectionAsync(chart)
                        .finally(() => setPlayingRequest(false));
                }}
            />
        </div>
    );
}
