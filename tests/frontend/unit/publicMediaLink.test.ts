import type { PublicMediaLinkHost, TMedia } from "@rockit/shared";
import { expect, it, vi } from "vitest";
import { SharedMediaLinkManager } from "../../../apps/mobile/lib/managers/sharedMediaLinkManager";
import {
    parsePublicMediaTimestamp,
    publicMediaPath,
} from "../../../packages/shared/src/utils/publicMediaLink";

const song = (publicId: string) =>
    ({ type: "song", publicId, name: publicId, duration_ms: 30000 }) as TMedia;

function fixture() {
    let current: TMedia | undefined;
    const responses = new Map<string, Promise<unknown>>();
    const host = {
        init: vi.fn(async () => {}),
        http: {
            getMediaAsync: vi.fn(
                (id: string) =>
                    responses.get(id) ??
                    Promise.resolve({
                        isOk: () => true,
                        result: { media: song(id) },
                    })
            ),
        },
        queueManager: {
            init: vi.fn(async () => {}),
            setMedia: vi.fn(([media]: TMedia[]) => {
                current = media;
            }),
            moveToMedia: vi.fn(),
            get currentMedia() {
                return current;
            },
            queueIdentity: {},
            currentQueueMediaId: 1,
        },
        mediaPlayerManager: {
            pause: vi.fn(),
            setMedia: vi.fn(async () => {}),
            setCurrentTime: vi.fn(),
            durationAtom: { get: () => 30 },
        },
        playerUIManager: { show: vi.fn() },
        notificationManager: { notifyError: vi.fn() },
        vocabularyManager: {
            vocabulary: { QUEUE_MEDIA_NOT_FOUND: "missing", ERROR: "error" },
        },
    };
    const manager = new SharedMediaLinkManager(
        () => host as unknown as PublicMediaLinkHost
    );
    return { host, manager, responses };
}

it("builds and parses timestamped links", () => {
    expect(publicMediaPath(song("a/b"), 12.9)).toBe("/?media=a%2Fb&t=12");
    expect(publicMediaPath(song("a"))).toBe("/?media=a");
    expect(
        publicMediaPath({ type: "album", publicId: "x" } as TMedia, 12)
    ).toBe("/album/x");
    expect(parsePublicMediaTimestamp("6032")).toBe(6032);
    for (const value of ["-1", "1e3", "abc", "", null, undefined])
        expect(parsePublicMediaTimestamp(value)).toBeUndefined();
});

it("opens a pending link once, paused at its timestamp", async () => {
    const { host, manager } = fixture();
    manager.receive({ publicId: "a", timestamp: 12 });
    await manager.openPendingAsync();
    await manager.openPendingAsync();
    expect(host.queueManager.setMedia).toHaveBeenCalledTimes(1);
    expect(host.mediaPlayerManager.pause).toHaveBeenCalled();
    expect(host.playerUIManager.show).toHaveBeenCalledTimes(1);
    expect(host.mediaPlayerManager.setCurrentTime).toHaveBeenCalledWith(12);
});

it("clamps a timestamp past the end and leaves plain links at the start", async () => {
    const { host, manager } = fixture();
    manager.receive({ publicId: "a", timestamp: 6032 });
    await manager.openPendingAsync();
    expect(host.mediaPlayerManager.setCurrentTime).toHaveBeenCalledWith(30);
    host.mediaPlayerManager.setCurrentTime.mockClear();
    manager.receive({ publicId: "a" });
    await manager.openPendingAsync();
    expect(host.mediaPlayerManager.setCurrentTime).not.toHaveBeenCalled();
});

it("lets the newest link win and drops in-flight links on stop", async () => {
    const { host, manager, responses } = fixture();
    let release!: (value: unknown) => void;
    responses.set("slow", new Promise((resolve) => (release = resolve)));
    manager.receive({ publicId: "slow" });
    const slow = manager.openPendingAsync();
    manager.receive({ publicId: "b" });
    await manager.openPendingAsync();
    release({ isOk: () => true, result: { media: song("slow") } });
    await slow;
    expect(host.queueManager.setMedia).toHaveBeenCalledTimes(1);
    expect(host.queueManager.currentMedia?.publicId).toBe("b");

    manager.receive({ publicId: "c" });
    const stopped = manager.openPendingAsync();
    manager.stop();
    await stopped;
    expect(host.queueManager.setMedia).toHaveBeenCalledTimes(1);
});

it("keeps a link received before login and reports unavailable media", async () => {
    const { host, manager, responses } = fixture();
    responses.set("gone", Promise.resolve({ isOk: () => false }));
    manager.receive({ publicId: "gone" });
    manager.stop();
    expect(manager.pendingAtom.get()?.publicId).toBe("gone");
    await manager.openPendingAsync();
    expect(host.notificationManager.notifyError).toHaveBeenCalledWith(
        "missing"
    );
    expect(host.playerUIManager.show).not.toHaveBeenCalled();
});
