import { JSX } from "react";
import type { Metadata } from "next";
import { EMediaType } from "@rockit/shared";
import { getPlaylist } from "@/lib/server/resources";
import { buildSharedMediaMetadata } from "@/lib/services/mediaMetadata";
import SyncCollectionClient from "@/components/RenderList/SyncCollectionClient";

/** Link previews still describe the playlist from the server. */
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

/** The playlist renders from the device's synced copy; the server sends the frame. */
export default async function PlaylistPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;
    return (
        <SyncCollectionClient publicId={publicId} type={EMediaType.Playlist} />
    );
}
