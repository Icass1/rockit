"use client";

import type { JSX } from "react";
import { useStore } from "@nanostores/react";
import { EMediaContextLocation } from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { LoaderCircle } from "lucide-react";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import { Http } from "@/lib/api/browser";
import { filterBySearch, sortItems } from "@/lib/utils/libraryItems";
import { LibraryMediaItem } from "@/components/Library/LibraryMediaItem";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/** Media of any type that friends sent to the user, newest first. */
export function SharedMedias({
    searchQuery,
    filterMode,
    viewMode,
    libraryIds,
}: {
    searchQuery: string;
    filterMode: EFilterMode;
    viewMode: EViewMode;
    /** Media saved directly, which can be removed from the library. */
    libraryIds: ReadonlySet<string>;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const session = useSession();
    const { sharingManager } = useRuntimeServices();
    // The inbox follows the server live, so a new or deleted share reloads this.
    const inbox = useStore(sharingManager.inboxAtom);
    const shares = inbox.map((share) => share.publicId).join();
    const { data, loading, error, refresh } = useAsyncResource(
        async () => {
            const response = await Http.getSharedMediasAsync();
            if (!response.isOk()) throw new Error(response.message);
            return response.result.medias;
        },
        `${session?.username}:${shares}`,
        !!session
    );
    const medias = sortItems(
        filterBySearch(data ?? [], searchQuery),
        filterMode
    );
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
            {loading ? (
                <span className="flex items-center gap-2">
                    <LoaderCircle
                        className="h-5 w-5 animate-spin motion-reduce:animate-none"
                        aria-hidden
                    />
                    {vocabulary.ARTIST_LOADING}
                </span>
            ) : error ? (
                <>
                    <p>{vocabulary.ERROR_GETTING_MEDIA}</p>
                    <button
                        type="button"
                        onClick={(): void => void refresh()}
                        className="bg-muted text-foreground-strong hover:bg-accent focus-visible:outline-primary min-h-11 rounded-full px-5 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                        {vocabulary.RETRY}
                    </button>
                </>
            ) : (
                <p>
                    {searchQuery.trim() && data?.length
                        ? vocabulary.SEARCH_NO_RESULTS
                        : vocabulary.NO_SHARED_MEDIA_YET}
                </p>
            )}
        </div>
    );
}
