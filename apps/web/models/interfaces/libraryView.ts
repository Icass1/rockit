import type {
    LibraryFolderResponse,
    LibraryMediaSearchResponse,
    SharedMediasResponse,
} from "@/dto";
import type { PagedSearchState } from "@/models/interfaces/pagedSearch";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";

type FoundMedia = LibraryMediaSearchResponse["medias"][number];

export interface SharedMediasState {
    medias: SharedMediasResponse["medias"];
    loading: boolean;
    failed: boolean;
    refresh: () => Promise<void>;
}

/** What the open tab, folder and search list. */
export interface ILibraryView {
    /** For All: media next to the folders, or everywhere while searching. */
    here: TFilteredLibrary;
    /** For the tab of a type: also what is inside the folders. */
    inside: TFilteredLibrary;
    folders: LibraryFolderResponse[];
    offline: TFilteredLibrary;
    shared: SharedMediasState;
    /** The shared media that match the search, sorted. */
    sharedMatches: SharedMediasState["medias"];
    /** The request that looks inside albums and playlists. */
    search: PagedSearchState<FoundMedia>;
    /** What it found that is not already listed. */
    found: FoundMedia[];
    /** Whether the open tab makes that request. */
    searchesCollections: boolean;
    /** Everything listed, with the contents of the listed folders. */
    listed: SharedMediasResponse["medias"];
}
