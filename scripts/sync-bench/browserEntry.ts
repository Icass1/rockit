import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import { MemorySyncStorage } from "@/lib/sync/engine/memorySyncStorage";
import {
    parseSyncBenchDump,
    runSyncBench,
    type SyncBenchResult,
} from "./syncBench";

declare global {
    interface Window {
        runSyncBench(
            url: string,
            storage: "indexeddb" | "memory"
        ): Promise<SyncBenchResult>;
        gc?: () => void;
    }
    interface Performance {
        memory?: { usedJSHeapSize: number };
    }
}

window.runSyncBench = async (url, storage) => {
    const input = parseSyncBenchDump(await (await fetch(url)).text());
    const name = `rockit-sync-bench-${Date.now()}`;
    const memory = new MemorySyncStorage();
    return runSyncBench(
        input,
        () => (storage === "memory" ? memory : new IndexedDbSyncStorage(name)),
        () => {
            window.gc?.();
            const heap = performance.memory;
            return heap ? heap.usedJSHeapSize / 2 ** 20 : null;
        }
    );
};
