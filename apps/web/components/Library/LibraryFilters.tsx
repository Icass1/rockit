"use client";

import type { JSX } from "react";
import { EContentType } from "@/models/enums/contentType";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export function LibraryFilters({
    activeType,
    setActiveType,
    inFolder = false,
}: {
    activeType: EContentType;
    setActiveType: (type: EContentType) => void;
    /** Shared and offline media are not kept in folders. */
    inFolder?: boolean;
}): JSX.Element {
    const $vocabulary = useVocabulary();

    const pills: { key: EContentType; label: string }[] = [
        { key: EContentType.All, label: $vocabulary.ALL },
        { key: EContentType.Albums, label: $vocabulary.ALBUMS },
        { key: EContentType.Playlists, label: $vocabulary.PLAYLISTS },
        { key: EContentType.Songs, label: $vocabulary.SONGS },
        { key: EContentType.Videos, label: $vocabulary.VIDEOS },
        { key: EContentType.Stations, label: $vocabulary.RADIO_STATIONS },
        { key: EContentType.Shared, label: $vocabulary.SHARED_2_YOU },
        { key: EContentType.Offline, label: $vocabulary.OFFLINE },
    ];
    const visible = inFolder
        ? pills.filter(
              ({ key }) =>
                  key !== EContentType.Shared && key !== EContentType.Offline
          )
        : pills;

    return (
        <div
            className="flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5"
            style={{ scrollbarWidth: "none" }}
        >
            {visible.map(({ key, label }): JSX.Element => (
                <button
                    key={key}
                    onClick={(): void => setActiveType(key)}
                    className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors select-none ${
                        activeType === key
                            ? "bg-foreground-strong text-background"
                            : "bg-muted text-foreground-strong hover:bg-accent"
                    }`}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}
