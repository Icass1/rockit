import type { SpotifyChartKey } from "@/dto";
import type { Vocabulary } from "@/models/types/vocabulary";

const titles = {
    spain: "HOME_CHART_TOP_SPAIN",
    global: "HOME_CHART_TOP_GLOBAL",
    "new-music-spain": "HOME_CHART_NEW_MUSIC_SPAIN",
} as const satisfies Record<SpotifyChartKey, keyof Vocabulary>;

export function getSpotifyChartTitle(
    key: SpotifyChartKey,
    vocabulary: Vocabulary | Record<string, string>
) {
    return vocabulary[titles[key]];
}

export const spotifyChartKeys = Object.keys(
    titles
) as readonly SpotifyChartKey[];

export function chartKeyForCollection(publicId: string) {
    return spotifyChartKeys.find((key) => publicId === "chart/" + key);
}
