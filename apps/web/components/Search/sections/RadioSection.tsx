"use client";

import { JSX, useState } from "react";
import Image from "next/image";
import {
    getSearchPlaybackId,
    type BaseSearchResultsItem,
} from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchRail from "@/components/Search/SearchRail";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

function RadioStationCard({
    station,
}: {
    station: BaseSearchResultsItem;
}): JSX.Element {
    const [imgSrc, setImgSrc] = useState(
        station.imageUrl.trim() || "/radio-placeholder.png"
    );

    const id = getSearchPlaybackId(station);
    return (
        <button
            type="button"
            disabled={!id}
            className="play-target w-36 flex-none cursor-pointer md:w-48"
            onClick={() => {
                if (id && !toggleCurrent(id))
                    void rockIt.stationManager.playStationByPublicId(id);
            }}
        >
            <PlaybackArt id={id} disabled={!id}>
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
        </button>
    );
}

export default function RadioSection({
    stations,
}: {
    stations: BaseSearchResultsItem[];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (stations.length === 0) return null;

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
                        />
                    ))}
            </SearchRail>
        </section>
    );
}
