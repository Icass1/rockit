"use client";

import { type JSX, type ReactNode } from "react";
import {
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { Download, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import QuickSelectionsSong from "@/components/Home/QuickSelectionsSong";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";

export default function QuickSelectionsSection({
    title,
    entries,
    collections,
}: {
    title: string;
    entries: AutoplayRecommendation[];
    collections?: ReactNode;
}): JSX.Element | null {
    const vocabulary = useVocabulary();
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
                        const track = getHomeMixTrack(entry);
                        const action = track.downloaded
                            ? vocabulary.PLAY
                            : vocabulary.DOWNLOAD;
                        const Icon = track.downloaded ? Play : Download;
                        return (
                            <button
                                key={`${track.name}:${getMediaArtistsString(track)}`}
                                type="button"
                                className="group hover:bg-muted flex min-w-0 items-center gap-2 rounded-lg py-2 pr-1 text-left"
                                title={`${action} · ${track.name}`}
                                onClick={() =>
                                    void rockIt.queueManager.playHomeMixAsync(
                                        entries,
                                        entry
                                    )
                                }
                            >
                                <RecommendationArtwork
                                    src={track.imageUrl}
                                    size={56}
                                    className="size-12 shrink-0 rounded-md object-cover"
                                />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate text-sm font-semibold">
                                        {track.name}
                                    </span>
                                    <span className="text-muted-foreground truncate text-xs">
                                        {getMediaArtistsString(track)}
                                    </span>
                                </span>
                                <Icon
                                    className="text-muted-foreground size-3.5 shrink-0"
                                    aria-label={action}
                                />
                            </button>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
