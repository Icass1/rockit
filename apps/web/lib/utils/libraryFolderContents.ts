import type { LibraryFolderResponse, LibraryMediaSearchResponse } from "@/dto";
import { libraryFolderPath } from "@rockit/ui/headless/libraryFolderTree";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";

/** The part of the library whose public ids pass the test. */
export function pickLibrary(
    library: TFilteredLibrary,
    test: (publicId: string) => boolean
): TFilteredLibrary {
    const pick = <T extends { publicId: string }>(items: T[]): T[] =>
        items.filter((item) => test(item.publicId));
    return {
        albums: pick(library.albums),
        playlists: pick(library.playlists),
        songs: pick(library.songs),
        videos: pick(library.videos),
        stations: pick(library.stations),
        shared: pick(library.shared),
    };
}

/** Everything saved in the library as one list. */
export function libraryMedias(
    library: TFilteredLibrary
): LibraryMediaSearchResponse["medias"] {
    return [
        ...library.albums,
        ...library.playlists,
        ...library.songs,
        ...library.videos,
        ...library.stations,
    ];
}

/** The media in a folder and in the folders below it. Everything for null. */
export function libraryFolderContents(
    library: TFilteredLibrary,
    state:
        | {
              folders: readonly LibraryFolderResponse[];
              locations: Readonly<Record<string, string>>;
          }
        | undefined,
    folderId: string | null
): TFilteredLibrary {
    if (!folderId || !state) return library;
    const inside = new Set(
        state.folders
            .filter((folder) =>
                libraryFolderPath(state.folders, folder.publicId).some(
                    (item) => item.publicId === folderId
                )
            )
            .map((folder) => folder.publicId)
    );
    return pickLibrary(library, (id) => inside.has(state.locations[id]));
}
