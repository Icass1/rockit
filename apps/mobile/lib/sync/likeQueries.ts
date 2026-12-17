import { featuredSongIdsQuery } from "@rockit/shared/lib/sync/domain/queries/featuredSongIdsQuery";
import { Http } from "@/lib/http";

/** The songs of a featured list, for its "like all" menu action. */
export const featuredSongIds = featuredSongIdsQuery(Http);
