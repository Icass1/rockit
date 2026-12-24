import type { LibraryFolderResponse } from "@rockit/shared";

/** A media or a folder of the library that can go inside a folder. */
export interface LibraryMovableItem {
    kind: "media" | "folder";
    publicId: string;
    name: string;
}

export interface LibraryFoldersState {
    covers: ReadonlyMap<string, string[]>;
    /** Whether some folder, or the top level, can take the item. */
    canMove: (item: LibraryMovableItem) => boolean;
    /** Lists the places the item can go to, and moves it to the chosen one. */
    showDestinations: (
        item: LibraryMovableItem,
        backAction: () => void
    ) => void;
    showFolderMenu: (folder: LibraryFolderResponse) => void;
    createFolder: () => void;
}
