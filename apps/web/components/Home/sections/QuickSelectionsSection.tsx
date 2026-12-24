"use client";

import { type JSX, type ReactNode } from "react";
import {
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import QuickSelectionsSong from "@/components/Home/QuickSelectionsSong";
import RecommendationChip from "@/components/Recommendations/RecommendationChip";
import { toggleCurrent } from "@/components/ui/Playback/Playback";

export default function QuickSelectionsSection({
    title,
    entries,
    collections,
}: {
    title: string;
    entries: AutoplayRecommendation[];
    collections?: ReactNode;
}): JSX.Element | null {
    if (!entries.length && !collections) return null;
    const songs = entries.flatMap((entry) =>
        entry.kind === "song" ? [entry.song] : []
    );

    return (
        <section className="home-section">
            <h2 className="home-heading">{title}</h2>
            {collections}
            {entries.length > 0 && (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 md:grid-cols-3 xl:grid-cols-4">
                    {entries.slice(0, 8).map((entry) => {
                        if (entry.kind === "song")
                            return (
                                <QuickSelectionsSong
                                    key={entry.song.publicId}
                                    song={entry.song}
                                    songs={songs}
                                />
                            );
                        const track = entry.item;
                        return (
                            <RecommendationChip
                                key={`${track.name}:${getMediaArtistsString(track)}`}
                                track={track}
                                onClick={() => {
                                    if (!toggleCurrent(track.publicId))
                                        void rockIt.queueManager.playHomeMixAsync(
                                            entries,
                                            entry
                                        );
                                }}
                            />
                        );
                    })}
                </div>
            )}
        </section>
    );
}
