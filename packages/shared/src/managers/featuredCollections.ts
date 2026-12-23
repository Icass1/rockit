import type {
    BasePlaylistWithMediasResponse,
    BasePlaylistWithoutMediasResponse,
    HomeStatsResponse,
    SpotifyChartKey,
} from "@/dto";
import type { BaseHttp } from "@/http/baseHttp";
import type { CollectionPageState } from "@/models/interfaces/collectionPageState";
import type { FeaturedCollectionKey } from "@/models/interfaces/featuredCollection";
import type { Vocabulary } from "@/models/types/vocabulary";
import { getSpotifyChartTitle } from "@/lib/spotifyCharts";

export function homeFeaturedCollectionKeys({
    songsByTimePlayed,
    randomSongsLastMonth,
    monthlyTop,
}: Pick<
    HomeStatsResponse,
    "songsByTimePlayed" | "randomSongsLastMonth" | "monthlyTop"
>): FeaturedCollectionKey[] {
    const keys: FeaturedCollectionKey[] = [];
    if (randomSongsLastMonth.length || songsByTimePlayed.length)
        keys.push("recent-mix");
    if (monthlyTop.length || songsByTimePlayed.length)
        keys.push("most-listened");
    return keys;
}

/** Local identity for a featured shortcut. Its contents are resolved when the user runs an action. */
export function featuredPlaylistReference(
    key: FeaturedCollectionKey,
    vocabulary: Vocabulary
): BasePlaylistWithoutMediasResponse {
    return playlistReference(key, getRockitListName(key, vocabulary));
}

export function chartPlaylistReference(
    key: SpotifyChartKey,
    vocabulary: Vocabulary | Record<string, string>
): BasePlaylistWithMediasResponse {
    return {
        ...playlistReference(
            "chart/" + key,
            getSpotifyChartTitle(key, vocabulary)
        ),
        medias: [],
        total: 0,
        limit: 100,
        offset: 0,
        hasMore: false,
    };
}

function playlistReference(
    key: string,
    name: string
): BasePlaylistWithoutMediasResponse {
    const owner = {
        type: "artist" as const,
        genre: null,
        provider: "Rock It!",
        publicId: "rockit",
        url: "",
        providerUrl: "",
        name: "Rock It!",
        imageUrl: "",
        dominantColor: "",
    };
    return {
        type: "playlist",
        description: null,
        provider: owner.provider,
        publicId: key,
        url: `/playlist/${key}`,
        providerUrl: "",
        name,
        contributors: [],
        imageUrl: "/rockit-background.png",
        owner,
        playableCount: 0,
    };
}

export async function loadFeaturedCollection(
    http: typeof BaseHttp,
    key: FeaturedCollectionKey
): Promise<BasePlaylistWithMediasResponse> {
    const loaders = {
        "last-month": () => http.getFeaturedLastMonth(),
        liked: () => http.getFeaturedLiked(),
        "most-listened": () => http.getFeaturedMostListened(),
        "recent-mix": () => http.getFeaturedRecentMix(),
        "year-recap": () => http.getFeaturedYearRecap(),
        "latest-downloads": () => http.getFeaturedLatestDownloads(),
    };
    const response = await loaders[key]();
    if (!response.isOk()) throw new Error(response.message);
    return response.result;
}

export function featuredCollectionSeed(
    playlist: BasePlaylistWithMediasResponse
): Partial<CollectionPageState> {
    return {
        collection: playlist,
        media: playlist.medias.map((entry) => entry.item),
        expandedByMediaId: Object.fromEntries(
            playlist.medias.map((entry) => [
                entry.item.publicId,
                entry.expanded,
            ])
        ),
        offset: playlist.offset,
        limit: playlist.limit,
        total: playlist.total,
        hasMore: playlist.hasMore,
    };
}

export function getRockitListName(
    key: string,
    vocabulary: Vocabulary,
    fallback = key
): string {
    const names: Record<FeaturedCollectionKey, string> = {
        liked: vocabulary.LIKED_SONGS,
        "most-listened": vocabulary.MOST_LISTENED,
        "recent-mix": vocabulary.RECENT_MIX,
        "last-month": vocabulary.NAV_LAST_MONTH,
        "year-recap": vocabulary.NAV_YEAR_RECAP,
        "latest-downloads": vocabulary.FEATURED_LATEST_DOWNLOADS,
    };
    return Object.prototype.hasOwnProperty.call(names, key)
        ? names[key as FeaturedCollectionKey]
        : fallback;
}
