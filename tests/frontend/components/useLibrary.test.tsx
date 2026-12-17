// @vitest-environment jsdom
import { SyncClientContext, useLibrary } from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

afterEach(cleanup);

const song = (publicId: string, addedAt: string) => [
    {
        table: "library",
        key: publicId,
        value: { publicId, type: "song", addedAt },
    },
    {
        table: "media",
        key: publicId,
        value: {
            publicId,
            media: {
                type: "song",
                publicId,
                name: `Song ${publicId}`,
                albumPublicId: null,
                artistPublicIds: [],
            },
        },
    },
];

function Songs() {
    const library = useLibrary();
    return (
        <ul>
            {library.songs.map((entry) => (
                <li key={entry.item.publicId}>{entry.item.name}</li>
            ))}
        </ul>
    );
}

describe("useLibrary", () => {
    it("lists the synced library and follows changes to it", () => {
        const client = new SyncClient({
            url: "ws://test/sync/v1",
            schemaVersion: 1,
            storage: new MemorySyncStorage(),
            tables: ROCKIT_SYNC_TABLES,
            mutations: [],
        });
        client.store.applyConfirmed(song("s1", "2026-01-01T00:00:00Z"));
        render(
            <SyncClientContext.Provider value={client}>
                <Songs />
            </SyncClientContext.Provider>
        );
        expect(
            screen.getAllByRole("listitem").map((li) => li.textContent)
        ).toEqual(["Song s1"]);

        act(() => {
            client.store.applyConfirmed(song("s2", "2026-02-01T00:00:00Z"));
        });
        expect(
            screen.getAllByRole("listitem").map((li) => li.textContent)
        ).toEqual(["Song s2", "Song s1"]);

        act(() => {
            client.store.applyConfirmed([
                { table: "library", key: "s1", value: null },
            ]);
        });
        expect(
            screen.getAllByRole("listitem").map((li) => li.textContent)
        ).toEqual(["Song s2"]);
    });
});
