import { JSX } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getArtist } from "@/lib/server/resources";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import ArtistClient from "@/components/Artist/ArtistClient";

export async function generateMetadata({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<Metadata> {
    const { publicId } = await params;

    const artist = await getArtist(publicId);

    if (!artist) {
        return {};
    }

    return buildSharedMediaMetadata(
        artist.artist,
        `/artist/${encodeURIComponent(publicId)}`
    );
}

export default async function ArtistPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;

    const artist = await getArtist(publicId);

    if (!artist) {
        console.error(`Artist response is ${artist}`);
        notFound();
    }

    return <ArtistClient key={publicId} initialPage={artist} />;
}
