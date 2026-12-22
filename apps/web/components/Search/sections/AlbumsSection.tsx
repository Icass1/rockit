"use client";

import { JSX } from "react";
import Image from "next/image";
import { BaseSearchResultsItem } from "@/dto";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchRail from "@/components/Search/SearchRail";
import SearchResultCard from "@/components/Search/SearchResultCard";

export default function AlbumsSection({
    albums,
}: {
    albums: BaseSearchResultsItem[];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (albums.length === 0) return null;

    return (
        <section className="text-foreground-strong py-2 md:py-6 md:pl-12">
            <h2 className="px-5 text-left text-2xl font-bold md:px-0 md:text-3xl">
                {$vocabulary.ALBUMS}
            </h2>
            <SearchRail kind="album">
                {albums.map((album): JSX.Element => (
                    <SearchResultCard
                        key={rockIt.searchManager.getResultKey(album)}
                        media={album}
                    >
                        <div className="w-36 flex-none cursor-pointer transition md:w-48">
                            <div className="play-collection overflow-hidden rounded-lg">
                                <Image
                                    sizes="(min-width: 768px) 192px, 144px"
                                    width={350}
                                    height={350}
                                    className="aspect-square w-full rounded-lg object-cover select-none"
                                    src={
                                        album.imageUrl?.trim() ||
                                        "/logo-banner.png"
                                    }
                                    alt={$vocabulary.COVER_OF.replace(
                                        "{name}",
                                        album.name
                                    )}
                                />
                            </div>
                            <span className="mt-2 block truncate text-center font-semibold">
                                {album.name}
                            </span>
                            <span className="text-muted-foreground block truncate text-center text-sm">
                                {album.artists.map((artist, i): JSX.Element => (
                                    <span key={artist.url + "-" + i}>
                                        {artist.name}
                                        {i < album.artists.length - 1
                                            ? ", "
                                            : ""}
                                    </span>
                                ))}
                            </span>
                        </div>
                    </SearchResultCard>
                ))}
            </SearchRail>
        </section>
    );
}
