import type { LibraryFolderResponse } from "@rockit/shared";

/** The folder and its parents, outermost first. Empty for an unknown folder. */
export function libraryFolderPath(
    folders: readonly LibraryFolderResponse[],
    publicId: string | null
): LibraryFolderResponse[] {
    const path: LibraryFolderResponse[] = [];
    let next = publicId;
    while (next) {
        const folder = folders.find((item) => item.publicId === next);
        if (!folder || path.includes(folder)) break;
        path.unshift(folder);
        next = folder.parentPublicId;
    }
    return path;
}

/** Whether a folder can move to the destination: not where it is, nor inside itself. */
export function canMoveLibraryFolder(
    folders: readonly LibraryFolderResponse[],
    folder: LibraryFolderResponse,
    destination: string | null
): boolean {
    return (
        folder.parentPublicId !== destination &&
        !libraryFolderPath(folders, destination).some(
            (item) => item.publicId === folder.publicId
        )
    );
}
