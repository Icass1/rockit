import { JSX } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BaseSongWithoutAlbumResponse, EMediaType } from "@rockit/shared";
import { getAlbum } from "@/lib/server/resources";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import SongSeededRecommendations from "@/components/Recommendations/SongSeededRecommendations";
import RenderListClient from "@/components/RenderList/RenderListClient";

export async function generateMetadata({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<Metadata> {
    const { publicId } = await params;

    const album = await getAlbum(publicId);

    if (!album) {
        return {};
    }

    return buildSharedMediaMetadata(
        album,
        `/album/${encodeURIComponent(publicId)}`
    );
}

export default async function AlbumPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;

    const albumResponse = await getAlbum(publicId);

    if (!albumResponse) {
        console.error(`Album response is ${albumResponse}`);
        notFound();
    }

    const albumMedia = albumResponse.songs.map(
        (m): BaseSongWithoutAlbumResponse => m
    );

    const seedSongPublicId = albumResponse.songs[0]?.publicId;

    return (
        <>
            <RenderListClient
                publicId={publicId}
                type={EMediaType.Album}
                title={albumResponse.name}
                artists={albumResponse.artists}
                media={albumMedia}
                listMedia={albumResponse}
                image={albumResponse.imageUrl}
                showMediaImage={false}
                showMediaIndex
            />
            {seedSongPublicId && (
                <SongSeededRecommendations
                    seedSongPublicId={seedSongPublicId}
                />
            )}
        </>
    );
}
