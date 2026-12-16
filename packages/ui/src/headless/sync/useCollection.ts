import { useEffect } from "react";
import { selectCollection } from "@rockit/shared/lib/sync/domain/selectors/collectionSelectors";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import type { SyncCollectionView } from "@rockit/shared/models/interfaces/syncCollection";
import { useSyncClient } from "./useSyncClient";
import { useSyncQuery } from "./useSyncQuery";

/**
 * An album or playlist from the local copy, or ``null`` while the device does
 * not hold it. One outside the user's library is subscribed while mounted, so
 * the server sends it and keeps it current; the rows stay cached afterwards.
 */
export function useCollection(publicId: string): SyncCollectionView | null {
    const client = useSyncClient();
    const view = useSyncQuery(
        (reader) => selectCollection(reader, publicId),
        [publicId]
    );
    const inLibrary = useSyncQuery(
        (reader) => reader.has(SYNC_TABLES.library, publicId),
        [publicId]
    );
    useEffect(() => {
        if (inLibrary) return;
        client.subscribe([publicId]);
        return () => client.unsubscribe([publicId]);
    }, [client, inLibrary, publicId]);
    return view;
}
