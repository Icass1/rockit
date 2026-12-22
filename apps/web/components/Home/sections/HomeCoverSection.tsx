"use client";

import { type JSX } from "react";
import type { BaseSongWithAlbumResponse, BaseVideoResponse } from "@/dto";
import {
    EMediaContextLocation,
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { Download, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

type Song = BaseSongWithAlbumResponse | BaseVideoResponse;

export default function HomeCoverSection({
    title,
    songs = [],
    recommendations,
}: {
    title: string;
    songs?: Song[];
    recommendations?: AutoplayRecommendation[];
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const mosaic = Boolean(recommendations && recommendations.length >= 5);
    const entries = recommendations
        ? recommendations.map((entry) => ({
              track: getHomeMixTrack(entry),
              play: () =>
                  rockIt.queueManager.playHomeMixAsync(recommendations, entry),
          }))
        : songs.map((track) => ({
              track,
              play: () =>
                  rockIt.queueManager.playRecommendedMediaAsync(track, songs),
          }));
    const visible = entries.slice(0, mosaic && entries.length >= 9 ? 9 : 5);
    if (!visible.length) return null;

    return (
        <section className="home-section">
            <h2 className="home-heading">{title}</h2>
            <div
                className={
                    mosaic
                        ? `grid grid-cols-4 gap-3 md:gap-4 ${visible.length > 5 ? "xl:grid-cols-6" : "max-w-4xl"}`
                        : "grid grid-cols-3 gap-3 md:grid-cols-5 md:gap-4"
                }
            >
                {visible.map(({ track, play }, index) => {
                    const artist = getMediaArtistsString(track);
                    const action = track.downloaded
                        ? vocabulary.PLAY
                        : vocabulary.DOWNLOAD;
                    const Icon = track.downloaded ? Play : Download;
                    const position = mosaic
                        ? index === 0
                            ? "col-span-2 row-span-2"
                            : index >= 5
                              ? "hidden xl:block"
                              : ""
                        : index >= 3
                          ? "hidden md:block"
                          : "";
                    return (
                        <MediaContextMenu
                            key={track.publicId ?? `${track.name}:${artist}`}
                            media={track}
                            openOnLeftClick={false}
                            location={EMediaContextLocation.HOME}
                            onPlay={play}
                            triggerClassName={`min-w-0 ${position}`}
                        >
                            <button
                                type="button"
                                className="group w-full rounded-lg text-left"
                                title={`${track.name} · ${artist}`}
                                aria-label={`${action} · ${track.name} · ${artist}`}
                                onClick={() => void play()}
                            >
                                <span className="relative block">
                                    <RecommendationArtwork
                                        src={track.imageUrl}
                                        size={mosaic && index === 0 ? 640 : 320}
                                        className="aspect-square w-full rounded-lg object-cover"
                                    />
                                    <span
                                        className={`absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-black/70 text-white transition-opacity duration-300 ${track.downloaded ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" : ""}`}
                                    >
                                        <Icon className="size-4" aria-hidden />
                                    </span>
                                </span>
                                {(!mosaic || index === 0) && (
                                    <span className="mt-2 block truncate text-sm font-medium">
                                        {track.name}
                                    </span>
                                )}
                            </button>
                        </MediaContextMenu>
                    );
                })}
            </div>
        </section>
    );
}
