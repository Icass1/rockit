import { cache, JSX } from "react";
import { notFound } from "next/navigation";
import {
    BasePlaylistWithMediasResponse,
    EMediaType,
    TMedia,
} from "@rockit/shared";
import { Disc3 } from "lucide-react";
import { getUserInServer } from "@/lib/getUserInServer";
import { getFeaturedListAsync } from "@/lib/server/resources";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import RenderListClient from "@/components/RenderList/RenderListClient";

const getFeatured = cache(
    async (): Promise<BasePlaylistWithMediasResponse | undefined> => {
        if (!(await getUserInServer())) return undefined;
        return getFeaturedListAsync("most-listened");
    }
);

export async function generateMetadata(): Promise<{ title: string }> {
    const { vocabulary } = await getRequestVocabulary();
    return { title: vocabulary.MOST_LISTENED };
}

export default async function MostListenedPage(): Promise<JSX.Element> {
    if (!(await getUserInServer())) return <></>;
    const [playlistResponse, { vocabulary }] = await Promise.all([
        getFeatured(),
        getRequestVocabulary(),
    ]);

    if (!playlistResponse) {
        notFound();
    }

    const playlistMedia = playlistResponse.medias.map((m): TMedia => m.item);
    const expandedByMediaId: Record<string, boolean> = {};
    for (const m of playlistResponse.medias) {
        expandedByMediaId[m.item.publicId] = m.expanded;
    }

    return (
        <RenderListClient
            publicId="most-listened"
            type={EMediaType.Playlist}
            title={vocabulary.MOST_LISTENED}
            artists={[playlistResponse.owner]}
            media={playlistMedia}
            listMedia={{ ...playlistResponse, name: vocabulary.MOST_LISTENED }}
            image={playlistResponse.imageUrl}
            showMediaImage
            showMediaIndex={false}
            expandedByMediaId={expandedByMediaId}
            coverOverlay={<Disc3 className="h-1/2 w-1/2" />}
        />
    );
}
