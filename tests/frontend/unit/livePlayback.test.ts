import {
    BaseMediaPlayerManager,
    getLiveStreamId,
    getLiveStreamUrl,
    setRockIt,
    type TMediaKind,
} from "@rockit/shared";
import { beforeEach, expect, test, vi } from "vitest";

const live = getLiveStreamUrl("download");
const song = {
    type: "song",
    publicId: "song",
    downloaded: true,
    audioUrl: live,
    duration_ms: 200_000,
};
const waitForStream = vi.fn();

class Player extends BaseMediaPlayerManager {
    position = 0;
    loads: string[] = [];
    playing = false;
    protected override loadNativeSource(_kind: TMediaKind, uri: string): void {
        this.loads.push(uri);
        this.position = 0;
    }
    protected override clearNativeSource(): void {}
    protected override playNative(): void {
        this.playing = true;
    }
    protected override pauseNative(): void {
        this.playing = false;
    }
    protected override seekNative(_kind: TMediaKind, sec: number): void {
        this.position = sec;
    }
    protected override getNativePosition(): number {
        return this.position;
    }
    protected override setNativeVolume(): void {}
    protected override getNativeVolume(): number {
        return 1;
    }
    protected override isNativePaused(): boolean {
        return !this.playing;
    }
    protected override async resolveMediaUriAsync(): Promise<string> {
        return live;
    }
    protected override async afterMediaLoadedAsync(): Promise<void> {}
}

beforeEach(() => {
    waitForStream.mockReset();
    setRockIt({
        http: { waitForStream },
        queueManager: {
            currentMedia: song,
            currentQueueMediaId: 0,
            currentQueueItem: undefined,
            queue: [{ media: song, queueMediaId: 0 }],
        },
        userManager: {
            currentTimeMsAtom: { get: () => 0 },
            queueTypeAtom: { get: () => "SORTED" },
            repeatModeAtom: { get: () => "OFF" },
        },
        // Offline, so playback does not wait for the server to grant it.
        webSocketManager: new Proxy(
            {},
            { get: (_, key) => (key === "isConnected" ? false : () => {}) }
        ),
    } as unknown as Parameters<typeof setRockIt>[0]);
});

const ready = (status: string) => ({ isOk: () => true, result: { status } });

test("only live addresses name a download", () => {
    expect(getLiveStreamId(live)).toBe("download");
    expect(getLiveStreamId("https://files.test/songs/1.mp3")).toBeUndefined();
    expect(getLiveStreamId(undefined)).toBeUndefined();
});

test("seeking waits for the download and then reloads the whole file once", async () => {
    const player = new Player();
    await player.setMedia();
    player.play();
    player.position = 12;

    waitForStream.mockResolvedValue(ready("live"));
    player.setCurrentTime(90);
    await vi.waitFor(() => expect(waitForStream).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve));
    expect(player.position).toBe(12);
    expect(player.loads).toHaveLength(1);

    waitForStream.mockResolvedValue(ready("complete"));
    player.setCurrentTime(90);
    await vi.waitFor(() => expect(player.position).toBe(90));
    expect(player.loads).toHaveLength(2);
    await vi.waitFor(() => expect(player.playing).toBe(true));

    player.setCurrentTime(30);
    expect(player.position).toBe(30);
    expect(waitForStream).toHaveBeenCalledTimes(2);
});
