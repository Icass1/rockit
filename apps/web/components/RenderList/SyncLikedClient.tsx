"use client";

import { useContext, useEffect, useMemo, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { SyncCollectionPager } from "@rockit/shared";
import {
    LIKED_PLAYLIST_ID,
    likedPlaylistSummary,
} from "@rockit/shared/lib/sync/domain/likedPlaylist";
import { selectLikedMedia } from "@rockit/shared/lib/sync/domain/selectors/likeSelectors";
import {
    SyncClientContext,
    useSyncClient,
    useSyncStatus,
} from "@rockit/ui/headless/sync";
import { Heart } from "lucide-react";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RenderList from "@/components/RenderList/RenderList";
import { SyncCollectionPlaceholder } from "@/components/RenderList/SyncCollectionClient";

function SyncedLiked(): JSX.Element {
    const vocabulary = useVocabulary();
    const client = useSyncClient();
    const pager = useMemo(
        () =>
            new SyncCollectionPager(
                LIKED_PLAYLIST_ID,
                client,
                selectLikedMedia
            ),
        [client]
    );
    const state = useStore(pager.state);
    useEffect(() => {
        pager.start();
        return () => pager.dispose();
    }, [pager]);
    const summary = useMemo(
        () => likedPlaylistSummary(vocabulary.LIKED_SONGS, state.total),
        [vocabulary.LIKED_SONGS, state.total]
    );
    return (
        <RenderList
            title={summary.name}
            artists={[summary.owner]}
            image={summary.imageUrl}
            media={state.media}
            listMedia={summary}
            showMediaImage
            showMediaIndex={false}
            listPublicId={LIKED_PLAYLIST_ID}
            coverOverlay={<Heart className="h-1/2 w-1/2" fill="white" />}
            pager={pager}
            total={state.total}
            offset={state.offset}
        />
    );
}

function SyncLikedWhenReady(): JSX.Element {
    const { hasData } = useSyncStatus();
    return hasData ? <SyncedLiked /> : <SyncCollectionPlaceholder />;
}

/**
 * The liked songs, read from the synced copy on this device: a like anywhere
 * shows here in the same frame, offline included, and searching filters
 * locally. The server and the first client render show the placeholder.
 */
export default function SyncLikedClient(): JSX.Element {
    const client = useContext(SyncClientContext);
    return client ? <SyncLikedWhenReady /> : <SyncCollectionPlaceholder />;
}
