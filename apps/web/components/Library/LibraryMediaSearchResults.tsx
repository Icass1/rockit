"use client";

import type { JSX } from "react";
import type { MediaTypeName } from "@/dto";
import { EMediaContextLocation } from "@rockit/shared";
import { LoaderCircle } from "lucide-react";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import { useLibraryMediaSearch } from "@/components/Library/hooks/useLibraryMediaSearch";
import { LibraryMediaItem } from "@/components/Library/LibraryMediaItem";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/**
 * Media of any type found by the server, such as what is inside saved albums and
 * playlists. It sits below the instant matches and leaves out what they show.
 */
export function LibraryMediaSearchResults({
    query,
    mediaType,
    filterMode,
    viewMode,
    shownIds,
    libraryIds,
    hasInstantMatches,
}: {
    query: string;
    /** Every type when it is missing. */
    mediaType?: MediaTypeName;
    filterMode: EFilterMode;
    viewMode: EViewMode;
    shownIds: ReadonlySet<string>;
    /** Media saved directly, which can be removed from the library. */
    libraryIds: ReadonlySet<string>;
    hasInstantMatches: boolean;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const search = useLibraryMediaSearch(query, filterMode, mediaType);
    const medias = search.items.filter(
        (media) => !shownIds.has(media.publicId)
    );
    const list = viewMode === EViewMode.List;
    const empty =
        !search.loading &&
        !search.error &&
        !search.hasMore &&
        medias.length === 0;
    // Everything found is already listed above.
    if (empty && hasInstantMatches) return <></>;

    return (
        <section
            aria-label={vocabulary.LIBRARY_COLLECTION_RESULTS}
            className="pb-4"
            aria-busy={search.loading}
        >
            <h3 className="px-4 pt-4 pb-3 text-xl font-bold text-balance md:text-2xl">
                {vocabulary.LIBRARY_COLLECTION_RESULTS}
            </h3>
            {medias.length > 0 && (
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
            )}
            <div
                className="text-foreground px-4 py-3 text-sm"
                role="status"
                aria-live="polite"
            >
                {search.loading ? (
                    <span className="flex items-center gap-2">
                        <LoaderCircle
                            className="h-4 w-4 animate-spin motion-reduce:animate-none"
                            aria-hidden
                        />
                        {vocabulary.SEARCH_LOADING}
                    </span>
                ) : search.error ? (
                    <p>{vocabulary.LIBRARY_SONG_SEARCH_INCOMPLETE}</p>
                ) : empty ? (
                    <p>{vocabulary.SEARCH_NO_RESULTS}</p>
                ) : null}
            </div>
            {(search.error || search.hasMore) && (
                <button
                    type="button"
                    disabled={search.loading}
                    onClick={search.error ? search.retry : search.loadMore}
                    className="bg-muted text-foreground-strong hover:bg-accent focus-visible:outline-primary mx-4 min-h-11 rounded-full px-5 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
                >
                    {search.error
                        ? vocabulary.RETRY
                        : vocabulary.SEARCH_LOAD_MORE}
                </button>
            )}
        </section>
    );
}
