import type { JSX } from "react";
import { notFound } from "next/navigation";
import {
    chartPlaylistReference,
    EMediaType,
    SpotifyChartKeySchema,
} from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import RenderListClient from "@/components/RenderList/RenderListClient";

export default async function ChartPage({
    params,
}: {
    params: Promise<{ key: string }>;
}): Promise<JSX.Element> {
    const result = SpotifyChartKeySchema.safeParse((await params).key);
    if (!result.success) notFound();
    const { vocabulary } = await getRequestVocabulary();
    const playlist = chartPlaylistReference(result.data, vocabulary);
    return (
        <RenderListClient
            publicId={playlist.publicId}
            type={EMediaType.Playlist}
            title={playlist.name}
            artists={[playlist.owner]}
            media={[]}
            listMedia={playlist}
            image={playlist.imageUrl}
            showMediaImage
            showMediaIndex={false}
            coverOverlay={
                <FeaturedArtwork
                    kind={result.data}
                    size={320}
                    fluid
                    caption={
                        result.data === "new-music-spain"
                            ? undefined
                            : vocabulary.HOME_CHART_TOP_50
                    }
                />
            }
        />
    );
}
