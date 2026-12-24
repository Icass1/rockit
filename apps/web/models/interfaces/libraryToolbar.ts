import type { EContentType } from "@/models/enums/contentType";
import type { EFilterMode } from "@/models/enums/filterMode";
import type { EViewMode } from "@/models/enums/viewMode";
import type { ILibraryView } from "@/models/interfaces/libraryView";

export interface ILibraryToolbarProps {
    activeType: EContentType;
    setActiveType: (type: EContentType) => void;
    /** The tabs that have something to show. */
    visibleTypes: ReadonlySet<EContentType>;
    filterMode: EFilterMode;
    cycleSortMode: () => void;
    viewMode: EViewMode;
    cycleView: () => void;
    searchQuery: string;
    setSearchQuery: (query: string) => void;
    /** Everything the open tab, folder and search list. */
    listed: ILibraryView["listed"];
    onUpload: () => void;
}
