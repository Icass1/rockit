"use client";

import { useMemo } from "react";
import type { MediaTypeName } from "@/dto";
import type { LibraryFoldersState } from "@rockit/ui/headless/useLibraryFolders";
import { EContentType } from "@/models/enums/contentType";
import { EFilterMode } from "@/models/enums/filterMode";
import type { ILibraryView } from "@/models/interfaces/libraryView";
import type {
    IUseLibraryDataReturn,
    TFilteredLibrary,
} from "@/models/interfaces/useLibraryData";
import {
    libraryFolderContents,
    libraryMedias,
    pickLibrary,
} from "@/lib/utils/libraryFolderContents";
import { filterBySearch, sortItems } from "@/lib/utils/libraryItems";
import { useLibraryMediaSearch } from "@/components/Library/hooks/useLibraryMediaSearch";
import { useSharedMedias } from "@/components/Library/hooks/useSharedMedias";

/** What the server calls the media of each tab, and where the library keeps it. */
const TABS: Partial<
    Record<EContentType, { type: MediaTypeName; list: keyof TFilteredLibrary }>
> = {
    [EContentType.Albums]: { type: "album", list: "albums" },
    [EContentType.Playlists]: { type: "playlist", list: "playlists" },
    [EContentType.Songs]: { type: "song", list: "songs" },
    [EContentType.Videos]: { type: "video", list: "videos" },
    [EContentType.Stations]: { type: "radio", list: "stations" },
};

export function useLibraryView({
    library,
    folders: folderState,
    folderId,
    activeType,
    filterMode,
    searchQuery,
    offlineIds,
}: {
    library: IUseLibraryDataReturn;
    folders: LibraryFoldersState | undefined;
    folderId: string | null;
    activeType: EContentType;
    filterMode: EFilterMode;
    searchQuery: string;
    /** The media available offline. */
    offlineIds: ReadonlySet<string>;
}): ILibraryView {
    const { filtered: matching, all: saved } = library;
    const query = searchQuery.trim().toLowerCase();
    const searching = !!query;
    const tab = TABS[activeType];
    const showAll = activeType === EContentType.All;

    // A search looks everywhere. Otherwise only what is directly in the open
    // folder, or at the top level, is listed next to the folders found there.
    const here = useMemo(
        () =>
            searching || !folderState
                ? matching
                : pickLibrary(
                      matching,
                      (id) => (folderState.locations[id] ?? null) === folderId
                  ),
        [searching, folderState, matching, folderId]
    );
    // The tab of a type has no folders to open, so it lists what is inside them.
    const inside = useMemo(
        () =>
            searching
                ? matching
                : libraryFolderContents(matching, folderState, folderId),
        [searching, folderState, matching, folderId]
    );
    const folders = useMemo(() => {
        const found = (folderState?.folders ?? []).filter((folder) =>
            query
                ? folder.name.toLowerCase().includes(query)
                : folder.parentPublicId === folderId
        );
        return filterMode === EFilterMode.ASC || filterMode === EFilterMode.DESC
            ? sortItems(found, filterMode)
            : found;
    }, [folderState, query, folderId, filterMode]);
    const offline = useMemo(
        () => pickLibrary(matching, (id) => offlineIds.has(id)),
        [matching, offlineIds]
    );

    const shared = useSharedMedias(activeType === EContentType.Shared);
    const sharedMatches = useMemo(
        () => sortItems(filterBySearch(shared.medias, searchQuery), filterMode),
        [shared.medias, searchQuery, filterMode]
    );

    // Folders, shared and offline media have no collections to look into.
    const searchesCollections = searching && (showAll || !!tab);
    const search = useLibraryMediaSearch(
        searchesCollections ? searchQuery : "",
        filterMode,
        tab?.type
    );

    const instant = useMemo(
        () =>
            showAll
                ? libraryMedias(here)
                : tab
                  ? inside[tab.list]
                  : activeType === EContentType.Offline
                    ? libraryMedias(offline)
                    : activeType === EContentType.Shared
                      ? sharedMatches
                      : [],
        [showAll, here, tab, inside, activeType, offline, sharedMatches]
    );
    const instantIds = useMemo(
        () => new Set(instant.map((media) => media.publicId)),
        [instant]
    );
    const found = search.items.filter(
        (media) => !instantIds.has(media.publicId)
    );
    const inFolders = useMemo(
        () =>
            showAll || activeType === EContentType.Folders
                ? folders.flatMap((folder) =>
                      libraryMedias(
                          libraryFolderContents(
                              saved,
                              folderState,
                              folder.publicId
                          )
                      )
                  )
                : [],
        [showAll, activeType, folders, saved, folderState]
    );

    return {
        here,
        inside,
        folders,
        offline,
        shared,
        sharedMatches,
        search,
        found,
        searchesCollections,
        listed: [...instant, ...inFolders, ...found],
    };
}
