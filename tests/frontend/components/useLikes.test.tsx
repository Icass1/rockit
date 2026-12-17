// @vitest-environment jsdom
import {
    SyncClientContext,
    useIsLiked,
    useLikeCommands,
} from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { rockitSyncMutations } from "../../../packages/shared/src/lib/sync/domain/mutations/rockitSyncMutations";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

afterEach(cleanup);

const renders: Record<string, number> = {};

function Row({ publicId }: { publicId: string }) {
    const liked = useIsLiked(publicId);
    const likes = useLikeCommands();
    renders[publicId] = (renders[publicId] ?? 0) + 1;
    return (
        <button onClick={() => likes.toggle(publicId, liked)}>
            {publicId}:{liked ? "liked" : "not liked"}
        </button>
    );
}

function client(): SyncClient {
    return new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: ROCKIT_SYNC_TABLES,
        mutations: rockitSyncMutations({ publicId: "me", username: "Me" }),
    });
}

describe("like hooks", () => {
    it("read false and do nothing without a sync client", () => {
        render(<Row publicId="s1" />);
        act(() => screen.getByRole("button").click());
        expect(screen.getByRole("button").textContent).toBe("s1:not liked");
    });

    it("show a like in the same render and re-render only that row", () => {
        const sync = client();
        render(
            <SyncClientContext.Provider value={sync}>
                <Row publicId="s1" />
                <Row publicId="s2" />
            </SyncClientContext.Provider>
        );
        const [s1, s2] = screen.getAllByRole("button");
        const before = { ...renders };
        act(() => s1.click());
        expect(s1.textContent).toBe("s1:liked");
        expect(s2.textContent).toBe("s2:not liked");
        expect(renders.s2).toBe(before.s2);

        act(() => {
            sync.store.applyConfirmed([
                {
                    table: "likes",
                    key: "s2",
                    value: { publicId: "s2", addedAt: "2026-01-01T00:00:00Z" },
                },
            ]);
        });
        expect(s2.textContent).toBe("s2:liked");
        act(() => s1.click());
        expect(s1.textContent).toBe("s1:not liked");
    });
});
