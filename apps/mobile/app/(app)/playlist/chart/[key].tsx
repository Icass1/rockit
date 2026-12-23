import { SpotifyChartKeySchema } from "@rockit/shared";
import { Redirect, useLocalSearchParams } from "expo-router";
import ChartTracks from "@/components/Home/HomeSpotifyCharts";

export default function ChartPage() {
    const result = SpotifyChartKeySchema.safeParse(useLocalSearchParams().key);
    if (!result.success) return <Redirect href="/" />;
    return <ChartTracks chart={result.data} />;
}
