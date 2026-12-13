import type { MediaDetailsResponse, MediaInfoResponse } from "@/dto";

export interface MediaInfoSection {
    title: string;
    rows: { label: string; value: string }[];
}

export interface MediaInfoWithProviderDetails extends MediaInfoResponse {
    providerDetails?: MediaDetailsResponse;
}
