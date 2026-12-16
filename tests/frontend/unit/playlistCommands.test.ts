import { describe, expect, it } from "vitest";
import { playlistCommands } from "../../../packages/shared/src/lib/sync/domain/commands/playlistCommands";
import { SYNC_MUTATIONS } from "../../../packages/shared/src/lib/sync/domain/mutations/syncMutationNames";

function recorder(): {
    calls: Array<{ name: string; args: unknown }>;
    mutate<A>(name: string, args: A): string;
} {
    const calls: Array<{ name: string; args: unknown }> = [];
    return {
        calls,
        mutate(name, args) {
            calls.push({ name, args });
            return String(calls.length);
        },
    };
}

describe("playlistCommands", () => {
    it("creates a playlist under a new public id", () => {
        const client = recorder();
        const publicId = playlistCommands.create(client, "Road trip");
        expect(publicId).toMatch(/^[A-Za-z0-9]{32}$/);
        expect(client.calls).toEqual([
            {
                name: SYNC_MUTATIONS.playlistCreate,
                args: { publicId, name: "Road trip", at: expect.any(String) },
            },
        ]);
    });

    it("sends rename, add and remove as their mutations", () => {
        const client = recorder();
        playlistCommands.rename(client, "p1", "New name");
        playlistCommands.addMedia(client, "p1", "s1");
        playlistCommands.removeMedia(client, "p1", "s1");
        expect(client.calls.map((call) => call.name)).toEqual([
            SYNC_MUTATIONS.playlistRename,
            SYNC_MUTATIONS.playlistAddMedia,
            SYNC_MUTATIONS.playlistRemoveMedia,
        ]);
        expect(client.calls[1].args).toEqual({
            playlistPublicId: "p1",
            mediaPublicId: "s1",
            at: expect.any(String),
        });
    });
});
