import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/memorySyncStorage";
import { describeSyncStorageContract } from "../fixtures/syncStorageContract";

describeSyncStorageContract("memory", {
    create: () => new MemorySyncStorage(),
});
