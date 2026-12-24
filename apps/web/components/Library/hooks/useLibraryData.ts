"use client";

import { useEffect, useMemo, useReducer } from "react";
import {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseVideoResponse,
    EEvent,
    IMediaAddedToLibraryEvent,
    IMediaRemovedFromLibraryEvent,
    LibraryMediasResponse,
} from "@rockit/shared";
import {
    ILibraryDataSnapshot,
    IUseLibraryDataProps,
    IUseLibraryDataReturn,
    TFilteredLibrary,
} from "@/models/interfaces/useLibraryData";
import { saveLibraryOffline } from "@/lib/offline/db";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    filterBySearch,
    sortItems,
    type SearchableItem,
} from "@/lib/utils/libraryItems";
import { useSession } from "@/components/providers/SessionProvider";

const EMPTY: TFilteredLibrary = {
    albums: [],
    playlists: [],
    songs: [],
    videos: [],
    stations: [],
    shared: [],
};

function extractItems(data: LibraryMediasResponse): TFilteredLibrary {
    return {
        albums: data.albums.map((a) => a.item),
        playlists: data.playlists.map((p) => p.item),
        songs: data.songs.map((s) => s.item),
        videos: data.videos.map((v) => v.item),
        stations: data.stations.map((s) => s.item),
        shared: data.shared.map((s) => s.item),
    };
}

type Action =
    | { type: "INIT"; data: LibraryMediasResponse }
    | { type: "REMOVE"; publicId: string }
    | {
          type: "ADD";
          media:
              | BaseSongWithAlbumResponse
              | BaseVideoResponse
              | BaseAlbumWithoutSongsResponse
              | BasePlaylistWithoutMediasResponse;
      };

function libraryReducer(
    state: ILibraryDataSnapshot | undefined,
    action: Action
): ILibraryDataSnapshot | undefined {
    switch (action.type) {
        case "INIT":
            return { ...extractItems(action.data), source: action.data };
        case "REMOVE": {
            if (!state) return state;
            const filter = <T extends { publicId: string }>(
                list: T[],
                publicId: string
            ): T[] =>
                list.filter((item): boolean => item.publicId !== publicId);
            return {
                ...state,
                songs: filter(state.songs, action.publicId),
                videos: filter(state.videos, action.publicId),
                albums: filter(state.albums, action.publicId),
                playlists: filter(state.playlists, action.publicId),
                shared: filter(state.shared, action.publicId),
                stations: filter(state.stations, action.publicId),
            };
        }
        case "ADD": {
            if (!state) return state;
            const addToArray = <T extends { publicId: string }>(
                arr: T[],
                item: T
            ): T[] => {
                if (arr.some((el): boolean => el.publicId === item.publicId))
                    return arr;
                return [...arr, item];
            };
            const _state = { ...state };
            switch (action.media.type) {
                case "song":
                    _state.songs = addToArray(_state.songs, action.media);
                    break;
                case "video":
                    _state.videos = addToArray(_state.videos, action.media);
                    break;
                case "album":
                    _state.albums = addToArray(_state.albums, action.media);
                    break;
                case "playlist":
                    _state.playlists = addToArray(
                        _state.playlists,
                        action.media
                    );
                    break;
                default:
                    break;
            }
            return _state;
        }
    }
}

export function useLibraryData({
    data,
    username,
    filterMode,
    searchQuery,
}: IUseLibraryDataProps): IUseLibraryDataReturn {
    const session = useSession();
    const active = session?.username === username;
    const [snapshot, dispatch] = useReducer(libraryReducer, undefined);
    // An account/data change must never expose the previous reducer snapshot.
    // Keep fallback arrays stable until the INIT effect commits the snapshot.
    const libraryData = useMemo(
        () =>
            active
                ? snapshot?.source === data
                    ? snapshot
                    : extractItems(data)
                : undefined,
        [active, data, snapshot]
    );
    useEffect((): void => {
        if (active) dispatch({ type: "INIT", data });
    }, [active, data]);

    useEffect((): void => {
        if (active) void saveLibraryOffline(username, data).catch(() => {});
    }, [active, username, data]);

    useEffect((): (() => void) | void => {
        if (!active) return;
        const handler = (e: IMediaRemovedFromLibraryEvent): void => {
            dispatch({ type: "REMOVE", publicId: e.publicId });
        };

        rockIt.eventManager.addEventListener(
            EEvent.MediaRemovedFromLibrary,
            handler
        );
        return (): void =>
            rockIt.eventManager.removeEventListener(
                EEvent.MediaRemovedFromLibrary,
                handler
            );
    }, [active, data]);

    useEffect((): (() => void) | void => {
        if (!active) return;
        let cancelled = false;
        const handler = (e: IMediaAddedToLibraryEvent): void => {
            rockIt.mediaManager.getMedia(e.publicId).then((data): void => {
                if (cancelled) return;
                if (data.isOk()) {
                    dispatch({
                        type: "ADD",
                        media: data.result.media as
                            | BaseSongWithAlbumResponse
                            | BaseVideoResponse
                            | BaseAlbumWithoutSongsResponse
                            | BasePlaylistWithoutMediasResponse,
                    });
                } else {
                    rockIt.notificationManager.notifyError(
                        rockIt.vocabularyManager.vocabulary.ERROR_GETTING_MEDIA
                    );
                }
            });
        };

        rockIt.eventManager.addEventListener(
            EEvent.MediaAddedToLibrary,
            handler
        );
        return (): void => {
            cancelled = true;
            rockIt.eventManager.removeEventListener(
                EEvent.MediaAddedToLibrary,
                handler
            );
        };
    }, [active, data]);

    const filtered = useMemo((): TFilteredLibrary => {
        if (!libraryData) return EMPTY;

        const apply = <T extends SearchableItem>(arr: T[]): T[] =>
            sortItems(filterBySearch(arr, searchQuery), filterMode);

        return {
            albums: apply(libraryData.albums),
            playlists: apply(libraryData.playlists),
            songs: apply(libraryData.songs),
            videos: apply(libraryData.videos),
            stations: apply(libraryData.stations),
            shared: apply(libraryData.shared),
        };
    }, [libraryData, searchQuery, filterMode]);

    const result: IUseLibraryDataReturn = {
        ...filtered,
        filtered,
        all: libraryData ?? EMPTY,
    };

    return result;
}
