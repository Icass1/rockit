"use client";

import { JSX } from "react";
import Image from "next/image";
import { BaseSearchResultsItem } from "@/dto";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchRail from "@/components/Search/SearchRail";
import SearchResultCard from "@/components/Search/SearchResultCard";
import { PlaybackArt } from "@/components/ui/Playback/Playback";

export default function SongsSection({
    songs,
}: {
    songs: BaseSearchResultsItem[];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (songs.length === 0) return null;

    return (
        <section className="text-foreground-strong py-2 md:py-6 md:pl-12">
            <h2 className="px-5 text-left text-2xl font-bold md:px-0 md:text-3xl">
                {$vocabulary.SONGS}
            </h2>
            <SearchRail kind="song">
                {songs.map((song): JSX.Element => (
                    <SearchResultCard
                        key={rockIt.searchManager.getResultKey(song)}
                        media={song}
                    >
                        <div className="search-song-card w-36 flex-none cursor-pointer md:w-48">
                            <div className="relative">
                                <PlaybackArt
                                    id={song.publicId}
                                    disabled={
                                        !song.downloaded || !song.publicId
                                    }
                                >
                                    <Image
                                        sizes="(min-width: 768px) 192px, 144px"
                                        width={350}
                                        height={350}
                                        className="aspect-square w-full rounded-lg object-cover select-none"
                                        src={
                                            song.imageUrl?.trim() ||
                                            "/logo-banner.png"
                                        }
                                        alt={$vocabulary.COVER_OF.replace(
                                            "{name}",
                                            song.name
                                        )}
                                    />
                                </PlaybackArt>
                            </div>
                            <span className="mt-2 block truncate text-center font-semibold">
                                {song.name}
                            </span>
                            <span className="text-muted-foreground block truncate text-center text-sm">
                                {song.artists.map((artist, i): JSX.Element => (
                                    <span key={artist.name}>
                                        {artist.name}
                                        {i < song.artists.length - 1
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
