import type { BaseSearchResultsItem } from "@/dto";

export interface SearchResultGroup {
    key: string;
    media: BaseSearchResultsItem;
    sources: BaseSearchResultsItem[];
}
