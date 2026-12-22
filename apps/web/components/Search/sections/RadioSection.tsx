"use client";

import { JSX, useState } from "react";
import Image from "next/image";
import type { BaseSearchResultsItem } from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchRail from "@/components/Search/SearchRail";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

function RadioStationCard({
    station,
    onPlay,
}: {
    station: BaseSearchResultsItem;
    onPlay: (station: BaseSearchResultsItem) => void;
}): JSX.Element {
    const [imgSrc, setImgSrc] = useState(
        station.imageUrl.trim() || "/radio-placeholder.png"
    );

    return (
        <div
            className="play-target w-36 flex-none cursor-pointer md:w-48"
            onClick={(): void => {
                if (
                    !toggleCurrent(
                        station.publicId ?? station.url?.split("/").pop()
                    )
                )
                    void onPlay(station);
            }}
        >
            <PlaybackArt id={station.publicId ?? station.url?.split("/").pop()}>
                <Image
                    sizes="(min-width: 768px) 192px, 144px"
                    width={350}
                    height={350}
                    className="aspect-square w-full rounded-lg object-cover select-none"
                    src={imgSrc}
                    alt={station.name}
                    loading="lazy"
                    unoptimized
                    onError={(): void => setImgSrc("/radio-placeholder.png")}
                />
            </PlaybackArt>
            <span className="mt-2 block truncate text-center font-semibold">
                {station.name}
            </span>
        </div>
    );
}

export default function RadioSection({
    stations,
}: {
    stations: BaseSearchResultsItem[];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (stations.length === 0) return null;

    const handlePlay = async (
        station: BaseSearchResultsItem
    ): Promise<void> => {
        const publicId = station.url?.split("/").pop();
        if (publicId) {
            await rockIt.stationManager.playStationByPublicId(publicId);
        }
    };

    return (
        <section className="text-foreground-strong py-2 md:py-6 md:pl-12">
            <h2 className="px-5 text-left text-2xl font-bold md:px-0 md:text-3xl">
                {$vocabulary.RADIO_STATIONS}
            </h2>
            <SearchRail kind="radio">
                {[...stations]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((station): JSX.Element => (
                        <RadioStationCard
                            key={station.providerUrl + station.name}
                            station={station}
                            onPlay={handlePlay}
                        />
                    ))}
            </SearchRail>
        </section>
    );
}
