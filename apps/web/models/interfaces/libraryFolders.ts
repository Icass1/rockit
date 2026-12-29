import type { LibraryFolderResponse, LibraryMediaSearchResponse } from "@/dto";

/** A media or a folder of the library that can go inside a folder. */
export interface LibraryMovableItem {
    kind: "media" | "folder";
    publicId: string;
    name: string;
}

export interface LibraryFoldersState {
    /** The folder whose page is open, or null on the library page. */
    folderId: string | null;
    folders: readonly LibraryFolderResponse[];
    locations: Readonly<Record<string, string>>;
    covers: ReadonlyMap<string, string[]>;
    /** A null destination is the top level of the library. */
    canMove: (item: LibraryMovableItem, destination: string | null) => boolean;
    move: (
        item: LibraryMovableItem,
        destination: string | null
    ) => Promise<boolean>;
    contents: (id: string) => LibraryMediaSearchResponse["medias"];
    moveSelection: (
        ids: string[],
        destination: string | null
    ) => Promise<boolean>;
    isEmpty: (folder: LibraryFolderResponse) => boolean;
    deleteFolder: (folder: LibraryFolderResponse) => Promise<boolean>;
    createFolder: () => void;
    editFolder: (folder: LibraryFolderResponse) => void;
}
