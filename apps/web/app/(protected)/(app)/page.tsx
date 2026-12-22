import type { JSX } from "react";
import type { Metadata } from "next";
import { ServerHttp } from "@/lib/api/server";
import { getUserInServer } from "@/lib/getUserInServer";
import { requireResult } from "@/lib/server/resources";
import { buildHomeData } from "@/lib/services/homeData";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import HomeClient from "@/components/Home/HomeClient";
import HomeDiscovery from "@/components/Home/HomeDiscovery";

/** Shared `?media=` links preview the media instead of the site defaults. */
export async function generateMetadata({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
    const { media: publicId } = await searchParams;
    if (typeof publicId !== "string" || !publicId) return {};
    const response = await ServerHttp.getMediaAsync(publicId);
    if (!response.isOk()) return {};
    return buildSharedMediaMetadata(
        response.result.media,
        `/?media=${encodeURIComponent(publicId)}`
    );
}

export default async function HomePage(): Promise<JSX.Element> {
    const [session, statsResponse, recommendations] = await Promise.all([
        getUserInServer(),
        ServerHttp.getHomeStats(),
        getUserInServer().then((session) =>
            session && session !== "offline"
                ? ServerHttp.getRecommendationsForYou(20, false)
                : undefined
        ),
    ]);
    const stats = requireResult(statsResponse);
    const data = buildHomeData(
        stats,
        recommendations?.isOk() ? recommendations.result : undefined
    );
    return (
        <>
            <HomeClient
                data={data}
                username={
                    !session || session === "offline" ? "" : session.username
                }
                initialHour={new Date().getUTCHours()}
                quickSelections={
                    <HomeDiscovery
                        data={data}
                        section="quick"
                        external={Boolean(session && session !== "offline")}
                    />
                }
                forYou={
                    <HomeDiscovery
                        data={data}
                        section="for-you"
                        external={Boolean(session && session !== "offline")}
                    />
                }
            />
        </>
    );
}
