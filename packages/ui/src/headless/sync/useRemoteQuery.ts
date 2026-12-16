import { useContext, useMemo } from "react";
import { remoteQueryKey } from "@rockit/shared/lib/sync/engine/remoteQuery";
import type {
    RemoteQueryDefinition,
    RemoteQueryState,
} from "@rockit/shared/models/interfaces/remoteQuery";
import { RemoteQueryContext } from "./syncContext";
import { useSyncAtom } from "./useSyncClient";

export interface RemoteQueryResult<T> extends RemoteQueryState<T> {
    /** Fetch again now, whatever the value's age. */
    refetch: () => void;
}

/**
 * Read data the engine cannot sync. The cached value, if any, is there on the
 * first render; a stale one is refreshed in the background. Changing
 * ``params`` cancels the request for the previous ones.
 *
 * ``definition`` should be a module-level constant.
 */
export function useRemoteQuery<P, T>(
    definition: RemoteQueryDefinition<P, T>,
    params: P
): RemoteQueryResult<T> {
    const client = useContext(RemoteQueryContext);
    if (!client) throw new Error("useRemoteQuery outside SyncProvider");
    const key = remoteQueryKey(definition, params);
    const handle = useMemo(
        () => client.query(definition, params),
        // ``key`` identifies ``params``.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [client, definition, key]
    );
    const state = useSyncAtom(handle);
    return useMemo(
        () => ({ ...state, refetch: handle.refetch }),
        [state, handle]
    );
}
