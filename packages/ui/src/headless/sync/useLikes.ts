import { useContext, useEffect, useMemo } from "react";
import { likeCommands } from "@rockit/shared/lib/sync/domain/commands/likeCommands";
import {
    selectCollectionLikes,
    selectIsLiked,
    selectLikedMedia,
} from "@rockit/shared/lib/sync/domain/selectors/likeSelectors";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import type { SyncCollectionLikes } from "@rockit/shared/models/interfaces/syncLikes";
import type { TMedia } from "@rockit/shared/models/types/media";
import { SyncClientContext } from "./syncContext";
import { useOptionalSyncQuery } from "./useOptionalSyncQuery";

const NO_MEDIA: TMedia[] = [];

/**
 * Whether the signed-in user likes a media, from the local copy. False while
 * no sync client runs. Re-renders only when this media's like changes.
 */
export function useIsLiked(publicId: string): boolean {
    return useOptionalSyncQuery(
        (reader) => selectIsLiked(reader, publicId),
        [publicId],
        false
    );
}

/** The liked media, most recently liked first, from the local copy. */
export function useLikedMedia(): TMedia[] {
    return useOptionalSyncQuery(selectLikedMedia, [], NO_MEDIA);
}

/**
 * How much of an album or playlist the user likes, or ``null`` while the
 * device does not hold it. While ``enabled``, one outside the library is
 * subscribed, so the server sends its entries.
 */
export function useCollectionLikeState(
    publicId: string,
    enabled = true
): SyncCollectionLikes | null {
    const client = useContext(SyncClientContext);
    const state = useOptionalSyncQuery(
        (reader) => selectCollectionLikes(reader, publicId),
        [publicId],
        null
    );
    const inLibrary = useOptionalSyncQuery(
        (reader) => reader.has(SYNC_TABLES.library, publicId),
        [publicId],
        false
    );
    useEffect(() => {
        if (!client || !enabled || inLibrary || !publicId) return;
        client.subscribe([publicId]);
        return () => client.unsubscribe([publicId]);
    }, [client, enabled, inLibrary, publicId]);
    return state;
}

/** Like commands bound to the signed-in user's client; no-ops without one. */
export function useLikeCommands(): {
    like(mediaPublicIds: string[]): void;
    unlike(mediaPublicIds: string[]): void;
    toggle(mediaPublicId: string, liked: boolean): void;
} {
    const client = useContext(SyncClientContext);
    return useMemo(
        () => ({
            like: (ids) => {
                if (client) likeCommands.like(client, ids);
            },
            unlike: (ids) => {
                if (client) likeCommands.unlike(client, ids);
            },
            toggle: (id, liked) => {
                if (client) likeCommands.toggle(client, id, liked);
            },
        }),
        [client]
    );
}
