import type { JSX } from "react";
import { notFound } from "next/navigation";
import { SpotifyChartKeySchema } from "@rockit/shared";
import ChartTracks from "@/components/Home/HomeSpotifyCharts";

export default async function ChartPage({
    params,
}: {
    params: Promise<{ key: string }>;
}): Promise<JSX.Element> {
    const result = SpotifyChartKeySchema.safeParse((await params).key);
    if (!result.success) notFound();
    return <ChartTracks chart={result.data} />;
}
