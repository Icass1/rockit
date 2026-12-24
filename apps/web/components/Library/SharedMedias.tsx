"use client";

import type { JSX } from "react";
import { EMediaContextLocation } from "@rockit/shared";
import { LoaderCircle } from "lucide-react";
import { EViewMode } from "@/models/enums/viewMode";
import type { SharedMediasState } from "@/models/interfaces/libraryView";
import { LibraryMediaItem } from "@/components/Library/LibraryMediaItem";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/** Media of any type that friends sent to the user, newest first. */
export function SharedMedias({
    shared,
    medias,
    viewMode,
    libraryIds,
}: {
    shared: SharedMediasState;
    /** Those that match the search, sorted. */
    medias: SharedMediasState["medias"];
    viewMode: EViewMode;
    /** Media saved directly, which can be removed from the library. */
    libraryIds: ReadonlySet<string>;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const list = viewMode === EViewMode.List;

    if (medias.length > 0)
        return (
            <div
                className={
                    list
                        ? "library-list px-2 py-1"
                        : viewMode === EViewMode.Masonry
                          ? "masonry-grid px-4 pt-4 pb-4"
                          : "library-grid px-4 py-4"
                }
            >
                {medias.map((media) => (
                    <LibraryMediaItem
                        key={media.publicId}
                        media={media}
                        variant={list ? "row" : "card"}
                        location={
                            libraryIds.has(media.publicId)
                                ? EMediaContextLocation.LIBRARY
                                : EMediaContextLocation.HOME
                        }
                    />
                ))}
            </div>
        );
    return (
        <div
            role="status"
            className="text-subtle-foreground flex flex-col items-center justify-center gap-4 py-16 text-base font-medium"
        >
            {shared.loading ? (
                <span className="flex items-center gap-2">
                    <LoaderCircle
                        className="h-5 w-5 animate-spin motion-reduce:animate-none"
                        aria-hidden
                    />
                    {vocabulary.ARTIST_LOADING}
                </span>
            ) : shared.failed ? (
                <>
                    <p>{vocabulary.ERROR_GETTING_MEDIA}</p>
                    <button
                        type="button"
                        onClick={(): void => void shared.refresh()}
                        className="bg-muted text-foreground-strong hover:bg-accent focus-visible:outline-primary min-h-11 rounded-full px-5 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                        {vocabulary.RETRY}
                    </button>
                </>
            ) : (
                <p>
                    {shared.medias.length
                        ? vocabulary.SEARCH_NO_RESULTS
                        : vocabulary.NO_SHARED_MEDIA_YET}
                </p>
            )}
        </div>
    );
}
