import { StatsRankedItemResponseSchema, type UserStatsV2Response } from "@/dto";
import { Http } from "@/lib/http";
import { defineRemoteQuery } from "@/lib/sync/engine/remoteQuery";

/**
 * The albums the user played most in the last 30 days, shown at the top of
 * the library. Stats cannot be synced, so they are a remote query: the cached
 * list renders at once and is refreshed in the background.
 */
export const libraryTopAlbumsQuery = defineRemoteQuery<
    null,
    UserStatsV2Response["topAlbums"]
>({
    name: "library.topAlbums",
    schema: StatsRankedItemResponseSchema.array(),
    freshForMs: 5 * 60_000,
    fetch: async () => {
        const response = await Http.getUserStatsV2({
            range: "30d",
            start: null,
            end: null,
            timezoneOffsetMinutes: 0,
        });
        if (!response.isOk()) throw new Error(response.message);
        return response.result.topAlbums;
    },
});
