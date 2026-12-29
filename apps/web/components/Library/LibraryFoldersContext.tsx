"use client";

import {
    createContext,
    useContext,
    useMemo,
    useState,
    type JSX,
    type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { LibraryFolderResponse } from "@/dto";
import { libraryFolderCovers } from "@rockit/ui/headless/libraryFolderCovers";
import { canMoveLibraryFolder } from "@rockit/ui/headless/libraryFolderTree";
import type { LibraryFoldersControl } from "@rockit/ui/headless/useLibraryFolders";
import type { LibraryFoldersState } from "@/models/interfaces/libraryFolders";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    libraryFolderContents,
    libraryMedias,
} from "@/lib/utils/libraryFolderContents";
import { libraryFolderUrl } from "@/lib/utils/libraryFolderUrl";
import LibraryFolderDialog from "@/components/Library/LibraryFolderDialog";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

const FoldersContext = createContext<LibraryFoldersState | undefined>(
    undefined
);

/** The library folders, or undefined outside the library pages. */
export const useLibraryFoldersContext = (): LibraryFoldersState | undefined =>
    useContext(FoldersContext);

const noFolders: LibraryFolderResponse[] = [];
const noLocations: Readonly<Record<string, string>> = {};

export function LibraryFoldersProvider({
    control,
    library,
    folderId,
    onCreated,
    children,
}: {
    control: LibraryFoldersControl;
    /** Everything in the library, whatever the search. */
    library: TFilteredLibrary;
    folderId: string | null;
    onCreated: () => void;
    children: ReactNode;
}): JSX.Element {
    const router = useRouter();
    const vocabulary = useVocabulary();
    const [dialog, setDialog] = useState<
        { folder?: LibraryFolderResponse } | undefined
    >();
    const folders = control.state?.folders ?? noFolders;
    const locations = control.state?.locations ?? noLocations;
    const media = useMemo(
        () => [
            ...library.albums,
            ...library.playlists,
            ...library.songs,
            ...library.videos,
            ...library.stations,
        ],
        [library]
    );
    const mediaIds = useMemo(
        () => new Set(media.map((item) => item.publicId)),
        [media]
    );
    const covers = useMemo(
        () => libraryFolderCovers(media, { folders, locations }),
        [media, folders, locations]
    );
    const parentId = folders.some((folder) => folder.publicId === folderId)
        ? folderId
        : null;
    const reportFailure = (saved: boolean): boolean => {
        if (!saved) rockIt.notificationManager.notifyError(vocabulary.ERROR);
        return saved;
    };
    const find = (publicId: string): LibraryFolderResponse | undefined =>
        folders.find((folder) => folder.publicId === publicId);

    const value: LibraryFoldersState = {
        folderId,
        folders,
        locations,
        covers,
        contents: (id) =>
            libraryMedias(
                libraryFolderContents(library, { folders, locations }, id)
            ),
        moveSelection: async (ids, destination) =>
            reportFailure(await control.moveSelection(ids, destination)),
        canMove: (item, destination) => {
            if (item.kind === "media")
                return (
                    mediaIds.has(item.publicId) &&
                    (locations[item.publicId] ?? null) !== destination
                );
            const folder = find(item.publicId);
            return (
                !!folder && canMoveLibraryFolder(folders, folder, destination)
            );
        },
        move: async (item, destination) => {
            if (item.kind === "media")
                return reportFailure(
                    await control.moveMedia(item.publicId, destination)
                );
            const folder = find(item.publicId);
            return (
                !!folder &&
                reportFailure(
                    await control.updateFolder(folder, {
                        parentPublicId: destination,
                    })
                )
            );
        },
        isEmpty: ({ publicId }) =>
            !folders.some((folder) => folder.parentPublicId === publicId) &&
            !Object.values(locations).includes(publicId),
        deleteFolder: async (folder) => {
            const deleted = reportFailure(
                await control.deleteFolder(
                    folder.publicId,
                    !value.isEmpty(folder)
                )
            );
            if (deleted && folder.publicId === folderId)
                router.replace(libraryFolderUrl(folder.parentPublicId));
            return deleted;
        },
        createFolder: () => setDialog({}),
        editFolder: (folder) => setDialog({ folder }),
    };

    return (
        <FoldersContext.Provider value={value}>
            {children}
            {dialog && (
                <LibraryFolderDialog
                    folder={dialog.folder}
                    onClose={() => setDialog(undefined)}
                    onSave={async ({ name, color }) => {
                        if (dialog.folder)
                            return control.updateFolder(dialog.folder, {
                                name,
                                color,
                            });
                        const created = await control.createFolder({
                            name,
                            parentPublicId: parentId,
                            color,
                        });
                        if (created) onCreated();
                        return created;
                    }}
                />
            )}
        </FoldersContext.Provider>
    );
}
