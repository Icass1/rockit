import type { EContentType } from "@/models/enums/contentType";
import type { EFilterMode } from "@/models/enums/filterMode";
import type { EViewMode } from "@/models/enums/viewMode";

export interface ILibraryToolbarProps {
    activeType: EContentType;
    setActiveType: (type: EContentType) => void;
    filterMode: EFilterMode;
    cycleSortMode: () => void;
    viewMode: EViewMode;
    cycleView: () => void;
    searchQuery: string;
    setSearchQuery: (query: string) => void;
    onUpload: () => void;
}
