"use client";

import type { BaseHttp } from "@rockit/shared";
import { useAsyncResource } from "./useAsyncResource";

/** Fetch only when the information surface opens; ignore stale requests on close. */
export function useMediaInfo(
    http: Pick<typeof BaseHttp, "getMediaInfo"> &
        Partial<Pick<typeof BaseHttp, "getMediaDetails">>,
    publicId: string | null | undefined,
    onError: (message: string) => void,
    errorMessage: string
) {
    return useAsyncResource(
        async () => {
            const [response, details] = await Promise.all([
                http.getMediaInfo(publicId!),
                http.getMediaDetails?.(publicId!).catch(() => undefined),
            ]);
            if (!response.isOk()) {
                onError(errorMessage);
                throw new Error(errorMessage);
            }
            if (response.result.status === "error") onError(errorMessage);
            return {
                ...response.result,
                providerDetails: details?.isOk() ? details.result : undefined,
            };
        },
        publicId ?? undefined,
        Boolean(publicId)
    );
}
