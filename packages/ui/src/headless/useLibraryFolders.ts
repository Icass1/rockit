import { useRef, useState } from "react";
import type {
    BaseHttp,
    HttpResult,
    LibraryFolderRequest,
    LibraryFolderResponse,
    LibraryMediasResponse,
} from "@rockit/shared";

type LibraryFoldersState = {
    folders: LibraryFolderResponse[];
    /** The folder of each media, by public id. Media at the top level are left out. */
    locations: Readonly<Record<string, string>>;
};

// Changes made to a loaded library, kept with it so that coming back to a screen
// that still holds the same response does not bring the old folders back.
const states = new WeakMap<LibraryMediasResponse, LibraryFoldersState>();

function stateOf(library: LibraryMediasResponse): LibraryFoldersState {
    const known = states.get(library);
    if (known) return known;
    const locations: Record<string, string> = {};
    for (const { item, folderPublicId } of [
        ...library.albums,
        ...library.playlists,
        ...library.songs,
        ...library.videos,
        ...library.stations,
    ])
        if (folderPublicId) locations[item.publicId] = folderPublicId;
    const state = { folders: library.folders, locations };
    states.set(library, state);
    return state;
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
    >,
    library?: LibraryMediasResponse
) {
    const pending = useRef<LibraryMediasResponse | undefined>(undefined);
    const [status, setStatus] = useState<{
        library?: LibraryMediasResponse;
        saving: boolean;
        error: boolean;
    }>({ saving: false, error: false });
    const current = status.library === library ? status : undefined;
    // Rendered from React state: a compiled component does not see the map change.
    const [changed, setChanged] = useState<{
        library: LibraryMediasResponse;
        state: LibraryFoldersState;
    }>();

    function change(
        target: LibraryMediasResponse,
        apply: (state: LibraryFoldersState) => LibraryFoldersState
    ): void {
        const state = apply(stateOf(target));
        states.set(target, state);
        setChanged({ library: target, state });
    }

    async function run<T>(
        request: () => Promise<HttpResult<T>>,
        apply: (state: LibraryFoldersState, result: T) => LibraryFoldersState
    ): Promise<boolean> {
        if (!library || pending.current === library) return false;
        pending.current = library;
        setStatus({ library, saving: true, error: false });
        let saved = false;
        try {
            const response = await request();
            if (response.isOk()) {
                change(library, (state) => apply(state, response.result));
                saved = true;
            }
        } catch {
            // Reported below like any other failed change.
        }
        if (pending.current === library) {
            pending.current = undefined;
            setStatus({ library, saving: false, error: !saved });
        }
        return saved;
    }

    return {
        state:
            changed && changed.library === library
                ? changed.state
                : library && stateOf(library),
        saving: current?.saving ?? false,
        error: current?.error ?? false,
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
                () =>
                    http.updateLibraryFolder(folder.publicId, {
                        name: folder.name,
                        parentPublicId: folder.parentPublicId,
                        color: folder.color,
                        ...change,
                    }),
                (state, updated) => ({
                    ...state,
                    folders: state.folders.map((item) =>
                        item.publicId === updated.publicId ? updated : item
                    ),
                })
            ),
        deleteFolder: (publicId: string) =>
            run(
                () => http.deleteLibraryFolder(publicId),
                (state) => ({
                    ...state,
                    folders: state.folders.filter(
                        (item) => item.publicId !== publicId
                    ),
                })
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
