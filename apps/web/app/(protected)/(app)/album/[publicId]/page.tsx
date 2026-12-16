import { JSX } from "react";
import type { Metadata } from "next";
import { EMediaType } from "@rockit/shared";
import { getAlbum } from "@/lib/server/resources";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import SyncCollectionClient from "@/components/RenderList/SyncCollectionClient";

/** Link previews still describe the album from the server. */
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

/** The album renders from the device's synced copy; the server sends the frame. */
export default async function AlbumPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;
    return <SyncCollectionClient publicId={publicId} type={EMediaType.Album} />;
}
