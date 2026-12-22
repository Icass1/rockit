"use client";

import { type JSX } from "react";
import type { BaseSongWithAlbumResponse, BaseVideoResponse } from "@/dto";
import {
    EMediaContextLocation,
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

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
                                className="play-target group w-full rounded-lg text-left"
                                title={`${track.name} · ${artist}`}
                                aria-label={`${action} · ${track.name} · ${artist}`}
                                onClick={() => {
                                    if (!toggleCurrent(track.publicId))
                                        void play();
                                }}
                            >
                                <PlaybackArt
                                    id={track.publicId}
                                    video={track.type === "video"}
                                    download={!track.downloaded}
                                >
                                    <RecommendationArtwork
                                        src={track.imageUrl}
                                        size={mosaic && index === 0 ? 640 : 320}
                                        className="aspect-square w-full rounded-lg object-cover"
                                    />
                                </PlaybackArt>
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
