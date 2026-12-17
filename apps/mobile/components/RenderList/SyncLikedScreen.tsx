import { useEffect, useMemo } from "react";
import { useStore } from "@nanostores/react";
import { SyncCollectionPager } from "@rockit/shared";
import {
    LIKED_PLAYLIST_ID,
    likedPlaylistSummary,
} from "@rockit/shared/lib/sync/domain/likedPlaylist";
import { selectLikedMedia } from "@rockit/shared/lib/sync/domain/selectors/likeSelectors";
import { useSyncClient } from "@rockit/ui/headless/sync";
import { useVocabulary } from "@/lib/vocabulary";
import RenderList from "@/components/RenderList/RenderList";

/**
 * The liked songs, read from the synced copy on this device: a like anywhere
 * shows here at once, offline included, and searching filters locally.
 */
export default function SyncLikedScreen() {
    const { vocabulary } = useVocabulary();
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
    const summary = likedPlaylistSummary(
        vocabulary.LIKED_SONGS,
        state.media.length
    );
    return (
        <RenderList
            collection={summary}
            featuredKind="liked"
            title={summary.name}
            imageUrl={summary.imageUrl}
            artists={[summary.owner]}
            media={state.media}
            showMediaIndex={false}
            showMediaImage
            listPublicId={LIKED_PLAYLIST_ID}
            expandedByMediaId={state.expandedByMediaId}
            pager={pager}
            total={state.total}
            offset={state.offset}
        />
    );
}
