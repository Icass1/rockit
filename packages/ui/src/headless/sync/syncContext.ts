import { createContext } from "react";
import type { SyncClient } from "@rockit/shared/lib/sync/syncClient";
import type { RockitSyncViewer } from "@rockit/shared/models/types/syncMutations";

/** The signed-in user's sync client, provided by ``SyncProvider``. */
export const SyncClientContext = createContext<SyncClient | null>(null);

/** The user the sync client runs for. */
export const SyncViewerContext = createContext<RockitSyncViewer | null>(null);
