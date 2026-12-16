import { readFileSync } from "node:fs";
import { MemorySyncStorage } from "@/lib/sync/engine/memorySyncStorage";
import { parseSyncBenchDump, runSyncBench } from "./syncBench";

/**
 * Node run of the sync benchmark, with memory storage:
 * NODE_OPTIONS=--expose-gc node node_modules/tsx/dist/cli.mjs \
 *   --tsconfig tests/frontend/tsconfig.json scripts/sync-bench/node.ts <dump.jsonl>
 */
async function main(): Promise<void> {
    const path = process.argv[2];
    if (!path)
        throw new Error("Pass the bootstrap dump written by the backend test");
    const input = parseSyncBenchDump(readFileSync(path, "utf8"));
    const storage = new MemorySyncStorage();
    const gc = (globalThis as { gc?: () => void }).gc;
    const result = await runSyncBench(
        input,
        () => storage,
        () => {
            gc?.();
            return gc ? process.memoryUsage().heapUsed / 2 ** 20 : null;
        }
    );
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

void main();
