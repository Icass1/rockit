import {
    BaseSongWithAlbumResponse,
    BaseVideoResponse,
    HomeStatsResponseSchema,
    MediaResponse,
    mixHomeRecommendations,
    placeHomeRecommendations,
} from "@rockit/shared";
import { Http } from "@/lib/http";
import useFetch from "@/lib/useFetch";

async function fetchRecommendations() {
    return Http.getRecommendationsForYou(20, false);
}

const fetchDailyMix = () => Http.getRecommendationsForYou(20, true, "daily");
const fetchWeeklyMix = () => Http.getRecommendationsForYou(20, true, "weekly");

export interface HomeData {
    songsByTimePlayed: BaseSongWithAlbumResponse[];
    randomSongsLastMonth: BaseSongWithAlbumResponse[];
    hiddenGems: BaseSongWithAlbumResponse[];
    nostalgicMix: BaseSongWithAlbumResponse[];
    communityTop: (BaseSongWithAlbumResponse | BaseVideoResponse)[];
    monthlyTop: BaseSongWithAlbumResponse[];
    recentlyClickedMedia: MediaResponse["media"][];
    isEmpty: boolean;
}

function transformStats(
    dataResponse: ReturnType<typeof HomeStatsResponseSchema.parse>
): HomeData {
    const songsByTimePlayed = dataResponse.songsByTimePlayed.map(
        (song) => song
    );
    const randomSongsLastMonth = dataResponse.randomSongsLastMonth.map(
        (song) => song
    );
    const hiddenGems = dataResponse.hiddenGems.map((song) => song);
    const communityTop = dataResponse.communityTop.map((song) => song);
    const monthlyTop = dataResponse.monthlyTop.map((song) => song);
    const recentlyClickedMedia = dataResponse.recentlyClickedMedia.map(
        (item) => item.media
    );

    const isEmpty =
        songsByTimePlayed.length === 0 &&
        randomSongsLastMonth.length === 0 &&
        hiddenGems.length === 0 &&
        communityTop.length === 0 &&
        monthlyTop.length === 0 &&
        dataResponse.nostalgicMix.length === 0 &&
        recentlyClickedMedia.length === 0;

    return {
        songsByTimePlayed,
        randomSongsLastMonth,
        hiddenGems,
        nostalgicMix: dataResponse.nostalgicMix,
        communityTop,
        monthlyTop,
        recentlyClickedMedia,
        isEmpty,
    };
}

export function useHomeData() {
    const { data, loading, error } = useFetch(Http.getHomeStats);
    const { data: recommendations } = useFetch(fetchRecommendations);
    const dailyMix = useFetch(fetchDailyMix);
    const weeklyMix = useFetch(fetchWeeklyMix);
    const charts = useFetch(Http.listSpotifyCharts);

    const hasRecommendations = Boolean(
        recommendations?.songs.length ||
        dailyMix.data?.songs.length ||
        dailyMix.data?.discover.length ||
        weeklyMix.data?.songs.length ||
        weeklyMix.data?.discover.length ||
        charts.data?.charts.length
    );

    if (!data && !hasRecommendations) {
        return {
            data: null,
            loading:
                loading ||
                dailyMix.loading ||
                weeklyMix.loading ||
                charts.loading,
            error,
        };
    }

    const stats = data
        ? transformStats(data)
        : {
              songsByTimePlayed: [],
              randomSongsLastMonth: [],
              hiddenGems: [],
              nostalgicMix: [],
              communityTop: [],
              monthlyTop: [],
              recentlyClickedMedia: [],
              isEmpty: true,
          };
    const selections = placeHomeRecommendations(
        recommendations?.songs ?? [],
        mixHomeRecommendations(
            recommendations?.songs ?? [],
            stats.randomSongsLastMonth
        ),
        dailyMix.data,
        weeklyMix.data
    );
    return {
        data: {
            ...stats,
            recommendations,
            dailyMix: dailyMix.data,
            weeklyMix: weeklyMix.data,
            spotifyCharts: charts.data?.charts ?? [],
            mixesLoading: dailyMix.loading || weeklyMix.loading,
            quickSelections: selections.quick,
            forYou: selections.forYou,
        },
        loading: false,
        error: undefined,
    };
}
