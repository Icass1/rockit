"use client";

import { useMemo } from "react";
import { useOptionalSyncQuery } from "@rockit/ui/headless/sync";
import { EFilterMode } from "@/models/enums/filterMode";
import type { SyncLibraryItems } from "@/models/interfaces/syncLibrary";
import {
    IUseLibraryDataProps,
    IUseLibraryDataReturn,
    TFilteredLibrary,
} from "@/models/interfaces/useLibraryData";
import { selectLibraryItems } from "@/lib/sync/domain/selectors/librarySelectors";

const EMPTY: SyncLibraryItems = {
    albums: [],
    playlists: [],
    songs: [],
    videos: [],
    stations: [],
};

type SearchableItem = {
    name?: string;
    artists?: Array<{ name: string }>;
    owner?: string | { name?: string };
};

function filterBySearch<T extends SearchableItem>(
    items: T[],
    query: string
): T[] {
    if (!query.trim()) return items;
    const q = query.toLowerCase();
    return items.filter((item): boolean => {
        if ((item.name?.toLowerCase() ?? "").includes(q)) return true;
        if (
            item.artists?.some((a): boolean => a.name.toLowerCase().includes(q))
        )
            return true;
        const ownerStr =
            typeof item.owner === "string"
                ? item.owner
                : (item.owner?.name ?? "");
        if (ownerStr.toLowerCase().includes(q)) return true;
        return false;
    });
}

function sortItems<T extends { name?: string }>(
    items: T[],
    mode: EFilterMode
): T[] {
    // The library arrives newest first, which is also the recently-added order.
    if (mode === EFilterMode.DEFAULT || mode === EFilterMode.RECENTLY_ADDED)
        return items;
    return [...items].sort((a, b): number => {
        const nameA = a.name?.toLowerCase() ?? "";
        const nameB = b.name?.toLowerCase() ?? "";
        return mode === EFilterMode.ASC
            ? nameA.localeCompare(nameB)
            : nameB.localeCompare(nameA);
    });
}

/**
 * The library page's lists, read from the synced copy and filtered and sorted
 * for display. ``initial`` stands in while there is no copy to read yet.
 */
export function useLibraryData({
    filterMode,
    searchQuery,
    initial,
}: IUseLibraryDataProps): IUseLibraryDataReturn {
    const library = useOptionalSyncQuery(
        (reader) => initial ?? selectLibraryItems(reader),
        [initial],
        initial ?? EMPTY
    );
    const items = useMemo(
        (): TFilteredLibrary => ({
            albums: library.albums.map((entry) => entry.item),
            playlists: library.playlists.map((entry) => entry.item),
            songs: library.songs.map((entry) => entry.item),
            videos: library.videos.map((entry) => entry.item),
            stations: library.stations.map((entry) => entry.item),
            shared: [],
        }),
        [library]
    );

    const filtered = useMemo((): TFilteredLibrary => {
        const apply = <T extends SearchableItem>(arr: T[]): T[] =>
            sortItems(filterBySearch(arr, searchQuery), filterMode);
        return {
            albums: apply(items.albums),
            playlists: apply(items.playlists),
            songs: apply(items.songs),
            videos: apply(items.videos),
            stations: apply(items.stations),
            shared: apply(items.shared),
        };
    }, [items, searchQuery, filterMode]);

    const librarySongIds = useMemo(
        () => items.songs.map((song) => song.publicId),
        [items]
    );

    return { ...filtered, librarySongIds, filtered };
}
