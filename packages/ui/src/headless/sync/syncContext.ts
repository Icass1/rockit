import { createContext } from "react";
import type { RemoteQueryClient } from "@rockit/shared/lib/sync/engine/remoteQuery";
import type { SyncClient } from "@rockit/shared/lib/sync/engine/syncClient";
import type { RockitSyncViewer } from "@rockit/shared/models/types/syncMutations";

/** The signed-in user's sync client, provided by ``SyncProvider``. */
export const SyncClientContext = createContext<SyncClient | null>(null);

/** The user the sync client runs for. */
export const SyncViewerContext = createContext<RockitSyncViewer | null>(null);

/** The signed-in user's remote-query cache, provided by ``SyncProvider``. */
export const RemoteQueryContext = createContext<RemoteQueryClient | null>(null);
