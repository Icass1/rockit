import "server-only";
import { cache, Suspense, type JSX } from "react";
import { buildHomeMix, placeHomeRecommendations } from "@rockit/shared";
import type { HomeData } from "@/models/interfaces/homeData";
import { ServerHttp } from "@/lib/api/server";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import HomeCollections from "@/components/Home/HomeCollections";
import HomeCoverSection from "@/components/Home/sections/HomeCoverSection";
import QuickSelectionsSection from "@/components/Home/sections/QuickSelectionsSection";

const loadMixes = cache(async () => {
    const [daily, weekly] = await Promise.all([
        ServerHttp.getRecommendationsForYou(20, true, "daily"),
        ServerHttp.getRecommendationsForYou(20, true, "weekly"),
    ]);
    return [
        daily.isOk() ? daily.result : undefined,
        weekly.isOk() ? weekly.result : undefined,
    ] as const;
});

const loadCharts = cache(async () => {
    const response = await ServerHttp.listSpotifyCharts();
    return response.isOk() ? response.result.charts : [];
});

async function Collections({ data }: { data: HomeData }): Promise<JSX.Element> {
    const [[daily, weekly], charts] = await Promise.all([
        loadMixes(),
        loadCharts(),
    ]);
    const mixes = [];
    if (daily)
        mixes.push({
            period: "daily" as const,
            tracks: buildHomeMix("daily", daily, data.songsByTimePlayed),
        });
    if (weekly)
        mixes.push({
            period: "weekly" as const,
            tracks: buildHomeMix("weekly", weekly, data.songsByTimePlayed),
        });
    return (
        <HomeCollections
            mixes={mixes.filter((mix) => mix.tracks.length > 0)}
            charts={charts}
            recentImage={
                (data.nostalgicMix[0] ?? data.randomSongsLastMonth[0])?.imageUrl
            }
            mostListenedImage={
                (data.monthlyTop[0] ?? data.songsByTimePlayed[0])?.imageUrl
            }
        />
    );
}

async function Section({
    data,
    section,
    external,
}: {
    data: HomeData;
    section: "quick" | "for-you";
    external: boolean;
}): Promise<JSX.Element | null> {
    const [{ vocabulary }, mixes] = await Promise.all([
        getRequestVocabulary(),
        external ? loadMixes() : Promise.resolve([]),
    ]);
    const selections = placeHomeRecommendations(
        data.recommendations?.songs ?? [],
        data.quickSelections,
        ...mixes
    );
    if (section === "for-you")
        return (
            <HomeCoverSection
                title={vocabulary.FOR_YOU}
                recommendations={selections.forYou}
            />
        );
    const recentImage = (data.nostalgicMix[0] ?? data.randomSongsLastMonth[0])
        ?.imageUrl;
    const mostListenedImage = (data.monthlyTop[0] ?? data.songsByTimePlayed[0])
        ?.imageUrl;
    const collectionFallback =
        recentImage !== undefined || mostListenedImage !== undefined ? (
            <HomeCollections
                mixes={[]}
                charts={[]}
                recentImage={recentImage}
                mostListenedImage={mostListenedImage}
            />
        ) : null;
    return (
        <QuickSelectionsSection
            title={vocabulary.QUICK_SELECTIONS}
            entries={selections.quick}
            collections={
                external ? (
                    <Suspense fallback={collectionFallback}>
                        <Collections data={data} />
                    </Suspense>
                ) : (
                    collectionFallback
                )
            }
        />
    );
}

export default function HomeDiscovery({
    data,
    section,
    external,
}: {
    data: HomeData;
    section: "quick" | "for-you";
    external: boolean;
}): JSX.Element {
    return (
        <Suspense
            fallback={
                <Section data={data} section={section} external={false} />
            }
        >
            <Section data={data} section={section} external={external} />
        </Suspense>
    );
}
