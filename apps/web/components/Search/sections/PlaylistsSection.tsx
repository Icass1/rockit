"use client";

import { JSX } from "react";
import Image from "next/image";
import { BaseSearchResultsItem } from "@/dto";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchRail from "@/components/Search/SearchRail";
import SearchResultCard from "@/components/Search/SearchResultCard";

export default function PlaylistsSection({
    playlists,
}: {
    playlists: BaseSearchResultsItem[];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (playlists.length === 0) return null;

    return (
        <section className="text-foreground-strong py-2 md:py-6 md:pl-12">
            <h2 className="px-5 text-left text-2xl font-bold md:px-0 md:text-3xl">
                {$vocabulary.PLAYLISTS}
            </h2>
            <SearchRail kind="playlist">
                {playlists.map((playlist): JSX.Element => (
                    <SearchResultCard
                        key={rockIt.searchManager.getResultKey(playlist)}
                        media={playlist}
                    >
                        <div className="w-36 flex-none cursor-pointer transition md:w-48">
                            <div className="play-collection overflow-hidden rounded-lg">
                                <Image
                                    sizes="(min-width: 768px) 192px, 144px"
                                    width={350}
                                    height={350}
                                    className="aspect-square w-full rounded-lg object-cover select-none"
                                    src={
                                        playlist.imageUrl?.trim() ||
                                        "/logo-banner.png"
                                    }
                                    alt={$vocabulary.COVER_OF.replace(
                                        "{name}",
                                        playlist.name
                                    )}
                                />
                            </div>
                            <span className="mt-2 block truncate text-center font-semibold">
                                {playlist.name}
                            </span>
                            <span className="text-muted-foreground block truncate text-center text-sm">
                                {playlist.artists[0]?.name ||
                                    $vocabulary.UNKNOWN}
                            </span>
                        </div>
                    </SearchResultCard>
                ))}
            </SearchRail>
        </section>
    );
}
