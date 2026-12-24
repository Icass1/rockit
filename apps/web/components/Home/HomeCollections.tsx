"use client";

import { useState, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import type { HomeMixPeriod } from "@/dto";
import {
    EMediaContextLocation,
    featuredPlaylistReference,
    getSpotifyChartTitle,
    spotifyChartKeys,
    type AutoplayRecommendation,
    type FeaturedCollectionKey,
} from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import { rockIt } from "@/lib/rockit/rockIt";
import ChartLink from "@/components/Home/ChartLink";
import HomeMix from "@/components/Home/HomeMix";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

export default function HomeCollections({
    mixes,
    featuredLists,
}: {
    mixes: { period: HomeMixPeriod; tracks: AutoplayRecommendation[] }[];
    featuredLists: FeaturedCollectionKey[];
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const [selected, setSelected] = useState<string>();
    const mix = mixes.find((item) => item.period === selected);
    const entries = [
        ...mixes.map(({ period }) => ({
            key: period,
            title:
                period === "daily"
                    ? vocabulary.HOME_MIX_DAILY
                    : vocabulary.HOME_MIX_WEEKLY,
            image: `/home-mixes/${period}.webp`,
            playlist: undefined,
        })),
        ...spotifyChartKeys.map((key) => ({
            key,
            title: getSpotifyChartTitle(key, vocabulary),
            image: undefined,
            playlist: undefined,
        })),
        ...featuredLists.map((key) => {
            const playlist = featuredPlaylistReference(key, vocabulary);
            return { key, title: playlist.name, image: undefined, playlist };
        }),
    ];
    if (!entries.length) return null;

    return (
        <div className="space-y-4">
            <div className="scrollbar-hide -mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-1 md:justify-start md:gap-4">
                {entries.map(({ key, title, image, playlist }) => {
                    const content = (
                        <>
                            <span className="play-collection group-aria-expanded:ring-primary relative block overflow-hidden rounded-lg group-aria-expanded:ring-2">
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
                            <span className="mt-2 line-clamp-2 text-sm font-medium">
                                {title}
                            </span>
                        </>
                    );
                    const classes =
                        "play-target relative group w-[clamp(5.5rem,10%,7rem)] shrink-0 rounded-lg text-left hover:text-primary";
                    if (
                        key === "spain" ||
                        key === "global" ||
                        key === "new-music-spain"
                    )
                        return (
                            <ChartLink
                                key={key}
                                chart={key}
                                title={title}
                                className={classes}
                            >
                                {content}
                            </ChartLink>
                        );
                    return playlist ? (
                        <MediaContextMenu
                            key={key}
                            media={playlist}
                            location={EMediaContextLocation.HOME}
                            triggerClassName={classes}
                        >
                            <Link
                                className="focus-visible:outline-ring block rounded-lg focus-visible:outline-2"
                                href={playlist.url}
                                title={title}
                                aria-haspopup="dialog"
                            >
                                {content}
                            </Link>
                            <CollectionPlay id={key} name={title} />
                        </MediaContextMenu>
                    ) : (
                        <div key={key} className={classes}>
                            <button
                                className="group w-full text-left"
                                type="button"
                                title={title}
                                aria-expanded={key === selected}
                                onClick={() =>
                                    setSelected(
                                        key === selected ? undefined : key
                                    )
                                }
                            >
                                {content}
                            </button>
                            <CollectionPlay
                                name={title}
                                onPlay={() =>
                                    void rockIt.queueManager.playHomeCollectionAsync(
                                        key,
                                        mixes.find((m) => m.period === key)
                                            ?.tracks
                                    )
                                }
                            />
                        </div>
                    );
                })}
            </div>
            {mix && <HomeMix key={mix.period} tracks={mix.tracks} />}
        </div>
    );
}
