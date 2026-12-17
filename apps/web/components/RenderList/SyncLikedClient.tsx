"use client";

import { useContext, useMemo, type JSX } from "react";
import type { BasePlaylistWithoutMediasResponse } from "@/dto";
import { EMediaType } from "@rockit/shared";
import {
    SyncClientContext,
    useLikedMedia,
    useSyncStatus,
} from "@rockit/ui/headless/sync";
import { Heart } from "lucide-react";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RenderListClient from "@/components/RenderList/RenderListClient";
import { SyncCollectionPlaceholder } from "@/components/RenderList/SyncCollectionClient";

const LIKED_PUBLIC_ID = "liked";
const LIKED_IMAGE = "/rockit-background.png";

function SyncedLiked(): JSX.Element {
    const vocabulary = useVocabulary();
    const media = useLikedMedia();
    const summary = useMemo(
        (): BasePlaylistWithoutMediasResponse => ({
            type: "playlist",
            description: null,
            provider: "Core",
            publicId: LIKED_PUBLIC_ID,
            url: "/playlist/liked",
            providerUrl: "",
            name: vocabulary.LIKED_SONGS,
            contributors: [],
            imageUrl: LIKED_IMAGE,
            owner: {
                type: "artist",
                genre: null,
                provider: "Core",
                publicId: "rockit",
                url: "",
                providerUrl: "",
                name: "Rock It!",
                imageUrl: "",
                dominantColor: "",
            },
            playableCount: media.length,
        }),
        [vocabulary.LIKED_SONGS, media.length]
    );
    return (
        <RenderListClient
            publicId={LIKED_PUBLIC_ID}
            type={EMediaType.Playlist}
            title={summary.name}
            artists={[summary.owner]}
            media={media}
            listMedia={summary}
            image={LIKED_IMAGE}
            showMediaImage
            showMediaIndex={false}
            coverOverlay={<Heart className="h-1/2 w-1/2" fill="white" />}
        />
    );
}

function SyncLikedWhenReady(): JSX.Element {
    const { hasData } = useSyncStatus();
    return hasData ? <SyncedLiked /> : <SyncCollectionPlaceholder />;
}

/**
 * The liked songs, read from the synced copy on this device: a like anywhere
 * shows here in the same frame, offline included. The server and the first
 * client render show the placeholder.
 */
export default function SyncLikedClient(): JSX.Element {
    const client = useContext(SyncClientContext);
    return client ? <SyncLikedWhenReady /> : <SyncCollectionPlaceholder />;
}
