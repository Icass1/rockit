import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import type {
    BaseHttp,
    HttpResult,
    LibraryFolderRequest,
    LibraryFolderResponse,
    LibraryMediasResponse,
} from "@rockit/shared";

export type LibraryFoldersState = {
    folders: LibraryFolderResponse[];
    /** The folder of each media, by public id. Media at the top level are left out. */
    locations: Readonly<Record<string, string>>;
};

type LatestFolders = {
    state: LibraryFoldersState;
    /** The loaded libraries that `state` is at least as recent as. */
    libraries: WeakSet<LibraryMediasResponse>;
};

// The library and each folder are separate pages holding their own response. They
// share the folders of the newest one, with the changes made since, so that going
// back to a page does not bring the old folders back.
let latest: LatestFolders | undefined;
const listeners = new Set<() => void>();

function setLatest(library: LibraryMediasResponse, state: LibraryFoldersState) {
    const libraries = latest?.libraries ?? new WeakSet();
    libraries.add(library);
    latest = { state, libraries };
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function loadedState(library: LibraryMediasResponse): LibraryFoldersState {
    const locations: Record<string, string> = {};
    for (const { item, folderPublicId } of [
        ...library.albums,
        ...library.playlists,
        ...library.songs,
        ...library.videos,
        ...library.stations,
    ])
        if (folderPublicId) locations[item.publicId] = folderPublicId;
    return { folders: library.folders, locations };
}

function withLocation(
    state: LibraryFoldersState,
    mediaPublicId: string,
    folderPublicId: string | null
): LibraryFoldersState {
    const locations = { ...state.locations };
    if (folderPublicId) locations[mediaPublicId] = folderPublicId;
    else delete locations[mediaPublicId];
    return { ...state, locations };
}

/** The folders of a loaded library and the changes a user can make to them. */
export function useLibraryFolders(
    http: Pick<
        typeof BaseHttp,
        | "createLibraryFolder"
        | "updateLibraryFolder"
        | "deleteLibraryFolder"
        | "moveLibraryMedia"
        | "moveLibrarySelection"
        | "dissolveLibraryFolder"
    >,
    library?: LibraryMediasResponse
) {
    const shared = useSyncExternalStore(
        subscribe,
        () => latest,
        () => undefined
    );
    const loaded = useMemo(() => library && loadedState(library), [library]);
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const [pending, setPending] = useState(0);
    useEffect(() => {
        if (library && loaded && !latest?.libraries.has(library))
            setLatest(library, loaded);
    }, [library, loaded]);

    function change(
        target: LibraryMediasResponse,
        apply: (state: LibraryFoldersState) => LibraryFoldersState
    ): void {
        setLatest(target, apply(latest?.state ?? loadedState(target)));
    }

    // Changes run one after another, so quick moves are never dropped.
    async function run<T>(
        request: () => Promise<HttpResult<T>>,
        apply: (state: LibraryFoldersState, result: T) => LibraryFoldersState
    ): Promise<boolean> {
        if (!library) return false;
        setPending((count) => count + 1);
        const saved = queue.current.then(async () => {
            try {
                const response = await request();
                if (!response.isOk()) return false;
                change(library, (state) => apply(state, response.result));
                return true;
            } catch {
                return false;
            } finally {
                setPending((count) => count - 1);
            }
        });
        queue.current = saved;
        return saved;
    }

    return {
        state:
            library && shared?.libraries.has(library) ? shared.state : loaded,
        saving: pending > 0,
        createFolder: (folder: LibraryFolderRequest) =>
            run(
                () => http.createLibraryFolder(folder),
                (state, created) => ({
                    ...state,
                    folders: [...state.folders, created],
                })
            ),
        updateFolder: (
            folder: LibraryFolderResponse,
            change: Partial<LibraryFolderRequest>
        ) =>
            run(
                () => {
                    const { name, parentPublicId, color } =
                        latest?.state.folders.find(
                            (item) => item.publicId === folder.publicId
                        ) ?? folder;
                    return http.updateLibraryFolder(folder.publicId, {
                        name,
                        parentPublicId,
                        color,
                        ...change,
                    });
                },
                (state, updated) => ({
                    ...state,
                    folders: state.folders.map((item) =>
                        item.publicId === updated.publicId ? updated : item
                    ),
                })
            ),
        deleteFolder: (publicId: string, dissolve = false) =>
            run(
                () =>
                    dissolve
                        ? http.dissolveLibraryFolder(publicId)
                        : http.deleteLibraryFolder(publicId),
                (state) => {
                    const parentPublicId =
                        state.folders.find((f) => f.publicId === publicId)
                            ?.parentPublicId ?? null;
                    const locations = { ...state.locations };
                    for (const [id, parent] of Object.entries(locations))
                        if (parent === publicId) {
                            if (parentPublicId) locations[id] = parentPublicId;
                            else delete locations[id];
                        }
                    return {
                        locations,
                        folders: state.folders
                            .filter((f) => f.publicId !== publicId)
                            .map((f) =>
                                f.parentPublicId === publicId
                                    ? { ...f, parentPublicId }
                                    : f
                            ),
                    };
                }
            ),
        moveSelection: (
            mediaPublicIds: string[],
            folderPublicId: string | null
        ) =>
            run(
                () =>
                    http.moveLibrarySelection({
                        mediaPublicIds,
                        folderPublicId,
                    }),
                (state) => {
                    const locations = { ...state.locations };
                    for (const id of mediaPublicIds) {
                        if (folderPublicId) locations[id] = folderPublicId;
                        else delete locations[id];
                    }
                    return { ...state, locations };
                }
            ),
        moveMedia: (mediaPublicId: string, folderPublicId: string | null) =>
            run(
                () => http.moveLibraryMedia(mediaPublicId, { folderPublicId }),
                (state) => withLocation(state, mediaPublicId, folderPublicId)
            ),
        /** Media removed from the library leave their folder on the server too. */
        forgetMedia: (mediaPublicId: string) => {
            if (library)
                change(library, (state) =>
                    withLocation(state, mediaPublicId, null)
                );
        },
    };
}

export type LibraryFoldersControl = ReturnType<typeof useLibraryFolders>;
