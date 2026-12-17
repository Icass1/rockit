// @vitest-environment jsdom
import {
    SyncClientContext,
    useCollection,
    useLibraryPlaylists,
} from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

afterEach(cleanup);

const AT = "2026-01-01T00:00:00Z";

function newClient(): SyncClient {
    return new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: ROCKIT_SYNC_TABLES,
        mutations: [],
    });
}

const album = {
    table: "collections",
    key: "a1",
    value: {
        publicId: "a1",
        summary: { type: "album", publicId: "a1", name: "Album", artists: [] },
        entries: [{ publicId: "s1", type: "song", addedAt: AT }],
    },
};
const song = {
    table: "media",
    key: "s1",
    value: {
        publicId: "s1",
        media: {
            type: "song",
            publicId: "s1",
            name: "Song",
            albumPublicId: null,
            artistPublicIds: [],
        },
    },
};

function Collection({ publicId }: { publicId: string }) {
    const view = useCollection(publicId);
    return <p>{view ? `${view.summary.name}:${view.media.length}` : "none"}</p>;
}

function Playlists() {
    const playlists = useLibraryPlaylists();
    return <p>{playlists.map((item) => item.name).join(",") || "empty"}</p>;
}

describe("useCollection", () => {
    it("subscribes to a collection outside the library while mounted", () => {
        const client = newClient();
        const subscribe = vi.spyOn(client, "subscribe");
        const unsubscribe = vi.spyOn(client, "unsubscribe");
        const view = render(
            <SyncClientContext.Provider value={client}>
                <Collection publicId="a1" />
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("none")).toBeTruthy();
        expect(subscribe).toHaveBeenCalledWith(["a1"]);

        act(() => {
            client.store.applyConfirmed([album, song]);
        });
        expect(screen.getByText("Album:1")).toBeTruthy();

        view.unmount();
        expect(unsubscribe).toHaveBeenCalledWith(["a1"]);
    });

    it("does not subscribe to a collection in the library", () => {
        const client = newClient();
        client.store.applyConfirmed([
            album,
            song,
            {
                table: "library",
                key: "a1",
                value: { publicId: "a1", type: "album", addedAt: AT },
            },
        ]);
        const subscribe = vi.spyOn(client, "subscribe");
        render(
            <SyncClientContext.Provider value={client}>
                <Collection publicId="a1" />
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("Album:1")).toBeTruthy();
        expect(subscribe).not.toHaveBeenCalled();
    });
});

describe("useLibraryPlaylists", () => {
    it("is empty without a sync client", () => {
        render(<Playlists />);
        expect(screen.getByText("empty")).toBeTruthy();
    });

    it("follows the library's playlists", () => {
        const client = newClient();
        render(
            <SyncClientContext.Provider value={client}>
                <Playlists />
            </SyncClientContext.Provider>
        );
        act(() => {
            client.store.applyConfirmed([
                {
                    table: "library",
                    key: "p1",
                    value: { publicId: "p1", type: "playlist", addedAt: AT },
                },
                {
                    table: "collections",
                    key: "p1",
                    value: {
                        publicId: "p1",
                        summary: {
                            type: "playlist",
                            publicId: "p1",
                            name: "Mine",
                        },
                        entries: [],
                    },
                },
            ]);
        });
        expect(screen.getByText("Mine")).toBeTruthy();
    });
});
