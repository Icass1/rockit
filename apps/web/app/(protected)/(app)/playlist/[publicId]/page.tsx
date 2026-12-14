import { JSX } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EMediaType, TMedia } from "@rockit/shared";
import { getUserInServer } from "@/lib/getUserInServer";
import { getPlaylist } from "@/lib/server/resources";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import PlaylistRecommendations from "@/components/Playlist/PlaylistRecommendations";
import RenderListClient from "@/components/RenderList/RenderListClient";

export async function generateMetadata({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<Metadata> {
    const { publicId } = await params;

    const playlist = await getPlaylist(publicId);

    if (!playlist) {
        return {};
    }

    return buildSharedMediaMetadata(
        playlist,
        `/playlist/${encodeURIComponent(publicId)}`
    );
}

export default async function PlaylistPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;

    const [playlistResponse, session] = await Promise.all([
        getPlaylist(publicId),
        getUserInServer(),
    ]);

    if (!playlistResponse) {
        console.error(`Playlist response is ${playlistResponse}`);
        notFound();
    }

    const playlistMedia = playlistResponse.medias.map((m): TMedia => m.item);
    const expandedByMediaId: Record<string, boolean> = {};
    for (const m of playlistResponse.medias) {
        expandedByMediaId[m.item.publicId] = m.expanded;
    }

    return (
        <>
            <RenderListClient
                publicId={publicId}
                type={EMediaType.Playlist}
                title={playlistResponse.name}
                artists={[playlistResponse.owner]}
                media={playlistMedia}
                listMedia={playlistResponse}
                image={playlistResponse.imageUrl}
                showMediaImage
                showMediaIndex={false}
                expandedByMediaId={expandedByMediaId}
            />
            {session && session !== "offline" && (
                <PlaylistRecommendations publicId={publicId} />
            )}
        </>
    );
}
