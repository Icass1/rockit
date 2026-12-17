import { afterEach, describe, expect, it, vi } from "vitest";
import { createAtom } from "../../../packages/shared/src/lib/store";
import { ROCKIT_SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { setActiveSync } from "../../../packages/shared/src/lib/sync/engine/activeSync";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";
import { BaseQueueManager } from "../../../packages/shared/src/managers/baseQueueManager";
import { EQueueType } from "../../../packages/shared/src/models/enums/queueType";
import type { TMedia } from "../../../packages/shared/src/models/types/media";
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

function setup(
    queueType: EQueueType = EQueueType.SORTED,
    queuePlatform?: {
        isOffline(): boolean;
        isSavedOffline(publicId: string): Promise<boolean>;
    }
) {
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
        {
            table: "collections",
            key: "a1",
            value: {
                publicId: "a1",
                summary: { type: "album", publicId: "a1", name: "a1" },
                entries: [{ publicId: "s3", type: "song", addedAt: AT }],
            },
        },
        {
            table: "library",
            key: "s1",
            value: { publicId: "s1", type: "song", addedAt: AT },
        },
        {
            table: "library",
            key: "a1",
            value: { publicId: "a1", type: "album", addedAt: AT },
        },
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
    const sendMediaClicked = vi.fn();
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
        webSocketManager: { sendCurrentQueue, sendMediaClicked },
        queuePlatform,
        notificationManager: { notifyError: vi.fn(), notifyWarn: vi.fn() },
        vocabularyManager: { vocabulary: {} },
        bookmarkManager: {},
    } as never);
    return { queueManager, sendCurrentQueue, sendMediaClicked, play, clear };
}

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

describe("startQueue from the device's copy", () => {
    it("starts the chosen song without a request and saves the queue", async () => {
        const { queueManager, sendCurrentQueue, play, clear } = setup();
        cleanup = clear;
        await queueManager.startQueue({
            source: "list",
            publicId: "p1",
            startPublicId: "s2",
        });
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

    it("leads the random order with the chosen song", async () => {
        const { queueManager, clear } = setup(EQueueType.RANDOM);
        cleanup = clear;
        await queueManager.startQueue({
            source: "list",
            publicId: "p1",
            startPublicId: "s3",
        });
        expect(queueManager.queue[0].media.publicId).toBe("s3");
        expect(queueManager.currentMediaAtom.get()?.publicId).toBe("s3");
    });
});

describe("startQueue for every source", () => {
    const ids = (queueManager: BaseQueueManager) =>
        queueManager.queue.map((item) => item.media.publicId);

    it("plays a selection the caller holds, recording the chosen media", async () => {
        const { queueManager, sendMediaClicked, play, clear } = setup(
            EQueueType.RANDOM
        );
        cleanup = clear;
        const media = ["s1", "s2", "s3"].map(
            (publicId) => song(publicId).value.media as unknown as TMedia
        );
        await queueManager.startQueue({
            source: "media",
            media,
            listPublicId: "home",
            startPublicId: "s2",
        });
        expect(queueManager.queue[0].media.publicId).toBe("s2");
        expect(sendMediaClicked).toHaveBeenCalledWith({ mediaPublicId: "s2" });
        expect(play).toHaveBeenCalledOnce();
    });

    it("mirrors a selection without saving or playing it", async () => {
        const { queueManager, sendCurrentQueue, play, clear } = setup();
        cleanup = clear;
        await queueManager.startQueue({
            source: "media",
            media: [song("s1").value.media as unknown as TMedia],
            startPublicId: "s1",
            persist: false,
            autoplay: false,
        });
        expect(queueManager.currentMediaAtom.get()?.publicId).toBe("s1");
        expect(sendCurrentQueue).not.toHaveBeenCalled();
        expect(play).not.toHaveBeenCalled();
    });

    it("plays several lists one after another", async () => {
        const { queueManager, clear } = setup();
        cleanup = clear;
        await queueManager.startQueue({
            source: "lists",
            publicIds: ["a1", "p1"],
            listPublicId: "library-albums",
        });
        expect(ids(queueManager)).toEqual(["s3", "s1", "s2", "s3"]);
    });

    it("plays the library's media once each", async () => {
        const { queueManager, clear } = setup();
        cleanup = clear;
        await queueManager.startQueue({ source: "library" });
        expect(ids(queueManager).sort()).toEqual(["s1", "s3"]);
    });

    it("offline, plays only the media saved on the device", async () => {
        const { queueManager, clear } = setup(EQueueType.SORTED, {
            isOffline: () => true,
            isSavedOffline: async (publicId) => publicId !== "s2",
        });
        cleanup = clear;
        await queueManager.startQueue({ source: "list", publicId: "p1" });
        expect(ids(queueManager)).toEqual(["s1", "s3"]);
    });
});
