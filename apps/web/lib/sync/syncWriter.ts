import type { SyncClient } from "@rockit/shared/lib/sync/engine/syncClient";

/** What the web's write wrappers need of the sync client. */
export type SyncWriter = Pick<SyncClient, "mutate" | "onServerChanges">;

/**
 * Runs ``then`` once, the next time the server's rows of ``table`` change.
 * After a mutation that is when the server has applied it, so views still
 * read from REST can refetch and find the change.
 */
export function onNextServerChange(
    client: SyncWriter,
    table: string,
    then: () => void
): void {
    const stop = client.onServerChanges((tables) => {
        if (tables && !tables.has(table)) return;
        stop();
        then();
    });
}
