import { Http } from "@/lib/http";
import { featuredSongIdsQuery } from "@/lib/sync/domain/queries/featuredSongIdsQuery";

/** The songs of a featured list, for its "like all" menu action. */
export const featuredSongIds = featuredSongIdsQuery(Http);
