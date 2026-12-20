"use client";

import { useState, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import type { HomeMixPeriod, SpotifyChartSummary } from "@/dto";
import {
    getSpotifyChartTitle,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import HomeMix from "@/components/Home/HomeMix";
import ChartTracks from "@/components/Home/HomeSpotifyCharts";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

export default function HomeCollections({
    mixes,
    charts,
    recentImage,
    mostListenedImage,
}: {
    mixes: { period: HomeMixPeriod; tracks: AutoplayRecommendation[] }[];
    charts: SpotifyChartSummary[];
    recentImage?: string;
    mostListenedImage?: string;
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const [selected, setSelected] = useState<string>();
    const mix = mixes.find((item) => item.period === selected);
    const chart = charts.find((item) => item.key === selected);

    const entries = [
        ...mixes.map(({ period }) => ({
            key: period,
            title:
                period === "daily"
                    ? vocabulary.HOME_MIX_DAILY
                    : vocabulary.HOME_MIX_WEEKLY,
            image: `/home-mixes/${period}.webp`,
            link: undefined,
        })),
        ...charts.map(({ key }) => ({
            key,
            title: getSpotifyChartTitle(key, vocabulary),
            image: undefined,
            link: undefined,
        })),
        ...(recentImage !== undefined
            ? [
                  {
                      key: "recent-mix",
                      title: vocabulary.RECENT_MIX,
                      image: recentImage,
                      link: "/playlist/recent-mix",
                  },
              ]
            : []),
        ...(mostListenedImage !== undefined
            ? [
                  {
                      key: "most-listened",
                      title: vocabulary.MOST_LISTENED,
                      image: mostListenedImage,
                      link: "/playlist/most-listened",
                  },
              ]
            : []),
    ];
    if (!entries.length) return null;

    return (
        <div className="space-y-4">
            <div className="scrollbar-hide -mx-1 flex gap-3 overflow-x-auto px-1 pb-1 md:justify-start md:gap-4">
                {entries.map(({ key, title, image, link }) => {
                    const content = (
                        <>
                            <span className="group-aria-expanded:ring-primary relative block overflow-hidden rounded-lg group-aria-expanded:ring-2">
                                {image === undefined ? (
                                    <FeaturedArtwork
                                        kind={key}
                                        size={100}
                                        fluid
                                        caption={
                                            key === "spain" || key === "global"
                                                ? vocabulary.HOME_CHART_TOP_50
                                                : undefined
                                        }
                                    />
                                ) : (
                                    <RecommendationArtwork
                                        src={image}
                                        size={160}
                                        className="aspect-square w-full object-cover"
                                    />
                                )}
                                {(key === "daily" || key === "weekly") && (
                                    <Image
                                        src="/logo-192.png"
                                        width={18}
                                        height={18}
                                        alt=""
                                        className="absolute bottom-1 left-1"
                                    />
                                )}
                            </span>
                            <span className="mt-2 block truncate text-sm font-medium">
                                {title}
                            </span>
                        </>
                    );
                    const classes =
                        "group w-[clamp(5.5rem,10%,7rem)] shrink-0 rounded-lg text-left hover:text-primary";
                    return link ? (
                        <Link className={classes} key={key} href={link}>
                            {content}
                        </Link>
                    ) : (
                        <button
                            className={classes}
                            key={key}
                            type="button"
                            title={title}
                            aria-expanded={key === selected}
                            onClick={() =>
                                setSelected(key === selected ? undefined : key)
                            }
                        >
                            {content}
                        </button>
                    );
                })}
            </div>
            {mix && <HomeMix key={mix.period} tracks={mix.tracks} />}
            {chart && <ChartTracks key={chart.key} chart={chart} />}
        </div>
    );
}
