import type { LibraryMediasResponse, UserStatsV2Response } from "@/dto";
import { EContentType } from "@/models/enums/contentType";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import type { IUseLibraryDataReturn } from "@/models/interfaces/useLibraryData";

export interface ILibraryInitialData {
    username: string;
    library: LibraryMediasResponse;
    topAlbums: UserStatsV2Response["topAlbums"];
}

export interface ILibraryListsProps {
    initialData: ILibraryInitialData;
    filterMode: EFilterMode;
    searchQuery: string;
    activeType: EContentType;
    viewMode: EViewMode;
    library: IUseLibraryDataReturn;
}
