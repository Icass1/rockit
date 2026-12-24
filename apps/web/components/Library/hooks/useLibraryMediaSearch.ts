"use client";

import { useCallback, useEffect, useState } from "react";
import type { LibraryMediaSearchResponse, MediaTypeName } from "@/dto";
import { useStore } from "@nanostores/react";
import { EEvent } from "@rockit/shared";
import { usePagedSearch } from "@rockit/ui/headless/usePagedSearch";
import { EFilterMode } from "@/models/enums/filterMode";
import type {
    PagedSearchResult,
    PagedSearchState,
} from "@/models/interfaces/pagedSearch";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

type LibraryMedia = LibraryMediaSearchResponse["medias"][number];

/** One debounced, bounded request; stale queries/accounts never publish their results. */
export function useLibraryMediaSearch(
    query: string,
    sortMode: EFilterMode,
    mediaType?: MediaTypeName
): PagedSearchState<LibraryMedia> {
    const username = useStore(rockIt.userManager.usernameAtom);
    const loggedIn = useStore(rockIt.userManager.loggedInAtom);
    const [revision, setRevision] = useState(0);
    const normalized = query.trim();
    useEffect(() => {
        const refresh = (): void => setRevision((value) => value + 1);
        const events = [
            EEvent.MediaAddedToLibrary,
            EEvent.MediaRemovedFromLibrary,
            EEvent.MediaAddedToPlaylist,
            EEvent.MediaRemovedFromPlaylist,
        ];
        for (const event of events)
            rockIt.eventManager.addEventListener(event, refresh);
        window.addEventListener("online", refresh);
        return (): void => {
            for (const event of events)
                rockIt.eventManager.removeEventListener(event, refresh);
            window.removeEventListener("online", refresh);
        };
    }, []);

    const fetchPage = useCallback(
        (query: string, offset: number, sort: string) =>
            fetchMedias(query, mediaType, offset, sort),
        [mediaType]
    );

    return usePagedSearch(
        {
            query: normalized,
            // Results of another account or type never belong to this search.
            scope: username ? `${username}:${mediaType ?? "all"}` : "",
            sort:
                sortMode === EFilterMode.ASC
                    ? "name_asc"
                    : sortMode === EFilterMode.DESC
                      ? "name_desc"
                      : sortMode === EFilterMode.RECENTLY_ADDED
                        ? "recent"
                        : "relevance",
            revision,
            enabled: loggedIn,
        },
        fetchPage
    );
}

async function fetchMedias(
    query: string,
    mediaType: MediaTypeName | undefined,
    offset: number,
    sort: string
): Promise<PagedSearchResult<LibraryMedia>> {
    const response = await Http.searchLibraryMediasAsync(
        query,
        mediaType,
        offset,
        50,
        sort
    );
    if (!response.isOk()) throw new Error(response.message);
    const page = response.result;
    return {
        items: page.medias,
        total: page.total,
        hasMore: page.hasMore,
        nextOffset: page.offset + page.limit,
    };
}
