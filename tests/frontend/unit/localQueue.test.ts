import { afterEach, describe, expect, it, vi } from "vitest";
import { createAtom } from "../../../packages/shared/src/lib/store";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { setActiveSync } from "../../../packages/shared/src/lib/sync/engine/activeSync";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";
import { BaseQueueManager } from "../../../packages/shared/src/managers/baseQueueManager";
import { EQueueType } from "../../../packages/shared/src/models/enums/queueType";
import { setRockIt } from "../../../packages/shared/src/rockit/rockitRef";

const AT = "2026-01-01T00:00:00Z";

const song = (publicId: string) => ({
    table: "media",
    key: publicId,
    value: {
        publicId,
        media: {
            type: "song",
            publicId,
            name: publicId,
            downloaded: true,
            duration_ms: 200_000,
            albumPublicId: null,
            artistPublicIds: [],
        },
    },
});

function setup(queueType: EQueueType = EQueueType.SORTED) {
    const store = new SyncStore(new Map(), ROCKIT_SYNC_TABLES);
    store.applyConfirmed([
        {
            table: "collections",
            key: "p1",
            value: {
                publicId: "p1",
                summary: { type: "playlist", publicId: "p1", name: "p1" },
                entries: ["s1", "s2", "s3"].map((publicId) => ({
                    publicId,
                    type: "song",
                    addedAt: AT,
                })),
            },
        },
        song("s1"),
        song("s2"),
        song("s3"),
    ]);
    const clear = setActiveSync({
        client: {
            status: createAtom({ hasData: true }),
            read: <T>(read: (reader: SyncStore) => T): T => read(store),
        },
        remote: {},
    } as never);
    // Any request would fail the test: a synced list starts without the network.
    const http = new Proxy(
        {},
        {
            get: (_, name) => () => {
                throw new Error(`unexpected request ${String(name)}`);
            },
        }
    );
    const sendCurrentQueue = vi.fn();
    const play = vi.fn();
    const queueManager = new BaseQueueManager();
    setRockIt({
        queueManager,
        http,
        mediaPlayerManager: { play },
        userManager: {
            queueTypeAtom: createAtom(queueType),
            queueType,
            loggedInAtom: createAtom(true),
        },
        webSocketManager: { sendCurrentQueue, sendMediaClicked: vi.fn() },
        notificationManager: { notifyError: vi.fn(), notifyWarn: vi.fn() },
        vocabularyManager: { vocabulary: {} },
        bookmarkManager: {},
    } as never);
    return { queueManager, sendCurrentQueue, play, clear };
}

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

describe("playCollection from the device's copy", () => {
    it("starts the chosen song in the same tick and saves the queue", () => {
        const { queueManager, sendCurrentQueue, play, clear } = setup();
        cleanup = clear;
        void queueManager.playCollection("p1", "s2");
        expect(queueManager.queue.map((item) => item.media.publicId)).toEqual([
            "s1",
            "s2",
            "s3",
        ]);
        expect(queueManager.currentMediaAtom.get()?.publicId).toBe("s2");
        expect(play).toHaveBeenCalledOnce();
        const sent = sendCurrentQueue.mock.calls.at(-1)?.[0];
        expect(
            sent.queue.map(
                (item: { mediaPublicId: string }) => item.mediaPublicId
            )
        ).toEqual(["s1", "s2", "s3"]);
        expect(
            sent.queue.every(
                (item: { listPublicId: string }) => item.listPublicId === "p1"
            )
        ).toBe(true);
    });

    it("leads the random order with the chosen song", () => {
        const { queueManager, clear } = setup(EQueueType.RANDOM);
        cleanup = clear;
        void queueManager.playCollection("p1", "s3");
        expect(queueManager.queue[0].media.publicId).toBe("s3");
        expect(queueManager.currentMediaAtom.get()?.publicId).toBe("s3");
    });
});
