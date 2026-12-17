import "server-only";
import { Suspense, type JSX } from "react";
import type { BaseSongWithAlbumResponse } from "@/dto";
import { buildHomeMix } from "@rockit/shared/lib/homeMix";
import type { HomeMixPeriod } from "@rockit/shared/models/types/homeMixPeriod";
import { ServerHttp } from "@/lib/api/server";
import { getUserInServer } from "@/lib/getUserInServer";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import HomeMix from "@/components/Home/HomeMix";

async function Mix({
    period,
    familiar,
}: {
    period: HomeMixPeriod;
    familiar: BaseSongWithAlbumResponse[];
}): Promise<JSX.Element | null> {
    const response = await ServerHttp.getRecommendationsForYou(
        20,
        true,
        period
    );
    if (!response.isOk()) return null;

    const tracks = buildHomeMix(period, response.result, familiar);
    if (!tracks.length) return null;

    const { vocabulary } = await getRequestVocabulary();
    return (
        <HomeMix
            title={
                period === "daily"
                    ? vocabulary.HOME_MIX_DAILY
                    : vocabulary.HOME_MIX_WEEKLY
            }
            provider={
                tracks.some((entry) => entry.kind === "discover")
                    ? response.result.discoverProvider
                    : null
            }
            tracks={tracks}
        />
    );
}

/** Stream each mix independently of Home and of the other Last.fm lookup. */
export default async function HomeDiscovery({
    familiar,
}: {
    familiar: BaseSongWithAlbumResponse[];
}): Promise<JSX.Element | null> {
    const session = await getUserInServer();
    if (!session || session === "offline") return null;

    return (
        <div className="mx-5 grid gap-3 empty:hidden md:mx-12 xl:grid-cols-2">
            <Suspense fallback={null}>
                <Mix period="daily" familiar={familiar} />
            </Suspense>
            <Suspense fallback={null}>
                <Mix period="weekly" familiar={familiar} />
            </Suspense>
        </div>
    );
}
