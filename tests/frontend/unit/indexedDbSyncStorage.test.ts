import "fake-indexeddb/auto";
import { IndexedDbSyncStorage } from "../../../packages/platform-browser/src/sync/indexedDbSyncStorage";
import { describeSyncStorageContract } from "../fixtures/syncStorageContract";

let database = 0;
let name = "";

describeSyncStorageContract("IndexedDB", {
    create: () => {
        database += 1;
        name = `rockit-sync-contract-${database}`;
        return new IndexedDbSyncStorage(name);
    },
    reopen: () => new IndexedDbSyncStorage(name),
});
