import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { BasePlaylistWithoutMediasResponse } from "@rockit/shared/dto/basePlaylistWithoutMediasResponse";
import { selectLibraryPlaylists } from "@rockit/shared/lib/sync/domain/selectors/librarySelectors";
import { SyncClientContext } from "./syncContext";

const NONE: BasePlaylistWithoutMediasResponse[] = [];
const noop = (): void => undefined;

/**
 * The playlists in the signed-in user's library, newest first, from the local
 * copy. Empty while no sync client runs (server render, signed out), so menus
 * that render anywhere in the app can call it.
 */
export function useLibraryPlaylists(): BasePlaylistWithoutMediasResponse[] {
    const client = useContext(SyncClientContext);
    const query = useMemo(
        () => client?.query(selectLibraryPlaylists) ?? null,
        [client]
    );
    const subscribe = useCallback(
        (onChange: () => void) => query?.listen(onChange) ?? noop,
        [query]
    );
    const snapshot = useCallback(() => query?.get() ?? NONE, [query]);
    return useSyncExternalStore(subscribe, snapshot, () => NONE);
}
