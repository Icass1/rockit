import {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useSyncExternalStore,
} from "react";
import { isFeaturedCollectionId } from "@rockit/shared";
import { likeCommands } from "@rockit/shared/lib/sync/domain/commands/likeCommands";
import type { FeaturedSongIdsParams } from "@rockit/shared/lib/sync/domain/queries/featuredSongIdsQuery";
import {
    selectCollectionLikes,
    selectIsLiked,
    selectLikedMedia,
    selectLikesOf,
} from "@rockit/shared/lib/sync/domain/selectors/likeSelectors";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import type { RemoteQueryDefinition } from "@rockit/shared/models/interfaces/remoteQuery";
import type { SyncCollectionLikes } from "@rockit/shared/models/interfaces/syncLikes";
import type { TMedia } from "@rockit/shared/models/types/media";
import { RemoteQueryContext, SyncClientContext } from "./syncContext";
import { useOptionalSyncQuery } from "./useOptionalSyncQuery";

const NO_MEDIA: TMedia[] = [];
const noop = (): void => undefined;

/** A featured list's song ids, or undefined until known or without a client. */
function useFeaturedSongIds(
    definition: RemoteQueryDefinition<FeaturedSongIdsParams, string[]>,
    publicId: FeaturedSongIdsParams
): string[] | undefined {
    const client = useContext(RemoteQueryContext);
    const handle = useMemo(
        () => (client && publicId ? client.query(definition, publicId) : null),
        [client, definition, publicId]
    );
    const subscribe = useCallback(
        (onChange: () => void) => handle?.listen(onChange) ?? noop,
        [handle]
    );
    const snapshot = useCallback(() => handle?.get().data, [handle]);
    return useSyncExternalStore(subscribe, snapshot, () => undefined);
}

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
 * How much of an album, playlist or featured list the user likes, or ``null``
 * while its songs are not known. While ``enabled``, an album or playlist
 * outside the library is subscribed, so the server sends its entries; a
 * featured list's songs come from ``featuredSongIds``, which each app builds
 * once with ``featuredSongIdsQuery``.
 */
export function useCollectionLikeState(
    publicId: string,
    enabled: boolean,
    featuredSongIds: RemoteQueryDefinition<FeaturedSongIdsParams, string[]>
): SyncCollectionLikes | null {
    const client = useContext(SyncClientContext);
    const featured = isFeaturedCollectionId(publicId);
    const featuredIds = useFeaturedSongIds(
        featuredSongIds,
        featured && enabled ? publicId : null
    );
    const collection = useOptionalSyncQuery(
        (reader) =>
            featuredIds
                ? selectLikesOf(reader, featuredIds)
                : featured
                  ? null
                  : selectCollectionLikes(reader, publicId),
        [publicId, featured, featuredIds],
        null
    );
    const inLibrary = useOptionalSyncQuery(
        (reader) => reader.has(SYNC_TABLES.library, publicId),
        [publicId],
        false
    );
    useEffect(() => {
        if (!client || !enabled || featured || inLibrary || !publicId) return;
        client.subscribe([publicId]);
        return () => client.unsubscribe([publicId]);
    }, [client, enabled, featured, inLibrary, publicId]);
    return collection;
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
