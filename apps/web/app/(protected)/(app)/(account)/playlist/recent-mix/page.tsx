import { cache, JSX } from "react";
import { notFound } from "next/navigation";
import {
    BasePlaylistWithMediasResponse,
    EMediaType,
    TMedia,
} from "@rockit/shared";
import { History } from "lucide-react";
import { getUserInServer } from "@/lib/getUserInServer";
import { getFeaturedListAsync } from "@/lib/server/resources";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import RenderListClient from "@/components/RenderList/RenderListClient";

const getFeatured = cache(
    async (): Promise<BasePlaylistWithMediasResponse | undefined> => {
        if (!(await getUserInServer())) return undefined;
        return getFeaturedListAsync("recent-mix");
    }
);

export async function generateMetadata(): Promise<{ title: string }> {
    const { vocabulary } = await getRequestVocabulary();
    return { title: vocabulary.RECENT_MIX };
}

export default async function RecentMixPage(): Promise<JSX.Element> {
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
            publicId="recent-mix"
            type={EMediaType.Playlist}
            title={vocabulary.RECENT_MIX}
            artists={[playlistResponse.owner]}
            media={playlistMedia}
            listMedia={{ ...playlistResponse, name: vocabulary.RECENT_MIX }}
            image={playlistResponse.imageUrl}
            showMediaImage
            showMediaIndex={false}
            expandedByMediaId={expandedByMediaId}
            coverOverlay={<History className="h-1/2 w-1/2" />}
        />
    );
}
