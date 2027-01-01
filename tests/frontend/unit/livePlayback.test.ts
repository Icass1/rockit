import {
    BaseMediaPlayerManager,
    getLiveStreamId,
    getLiveStreamUrl,
    setRockIt,
    type TMediaKind,
    type TPlayableMedia,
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
const startStream = vi.fn();
const notifyError = vi.fn();
const missing = (publicId: string, type = "song") => ({
    type,
    publicId,
    downloaded: false,
    audioUrl: null,
    videoUrl: null,
    duration_ms: 200_000,
});
type Media = Omit<typeof song, "audioUrl"> & { audioUrl: string | null };
/** The part of the queue the player needs, with real change notifications. */
const queue = {
    items: [] as { media: Media; queueMediaId: number }[],
    currentQueueMediaId: 0,
    listeners: new Set<(media: Media) => void>(),
    refreshed: [] as string[],
    set(...medias: Media[]) {
        this.items = medias.map((media, queueMediaId) => ({
            media,
            queueMediaId,
        }));
        this.currentQueueMediaId = 0;
        this.refreshed = [];
        this.listeners.clear();
    },
    complete(publicId: string) {
        for (const item of this.items)
            if (item.media.publicId === publicId)
                item.media = {
                    ...item.media,
                    downloaded: true,
                    audioUrl: "https://files.test/" + publicId,
                };
        this.listeners.forEach((listener) => listener(this.currentMedia));
    },
    get queue() {
        return this.items;
    },
    get currentMedia() {
        return this.items[this.currentQueueMediaId].media;
    },
    get currentQueueItem() {
        return this.items[this.currentQueueMediaId];
    },
    queueIdentity: {},
    lastNavigationDirection: 1,
    queueAtom: { listen: () => () => {} },
    currentMediaAtom: {
        listen: (listener: (media: Media) => void) => {
            queue.listeners.add(listener);
            return () => queue.listeners.delete(listener);
        },
    },
    peekNextQueueItem() {
        return this.items[(this.currentQueueMediaId + 1) % this.items.length];
    },
    setQueueMediaId(id: number) {
        this.currentQueueMediaId = id;
    },
    async refreshDownloadedMediaAsync(publicId: string) {
        this.refreshed.push(publicId);
        this.complete(publicId);
        return true;
    },
};

class Player extends BaseMediaPlayerManager {
    position = 0;
    loads: string[] = [];
    kinds: TMediaKind[] = [];
    playing = false;
    protected override loadNativeSource(_kind: TMediaKind, uri: string): void {
        this.loads.push(uri);
        this.kinds.push(_kind);
        this.position = 0;
    }
    protected override clearNativeSource(): void {}
    protected override playNative(): void {
        this.playing = true;
        this.onNativePlaying();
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
    protected override async resolveMediaUriAsync(
        media: TPlayableMedia
    ): Promise<string> {
        return media.publicId === "song"
            ? live
            : "https://files.test/" + media.publicId;
    }
    protected override async afterMediaLoadedAsync(): Promise<void> {}
}

beforeEach(() => {
    waitForStream.mockReset();
    notifyError.mockReset();
    startStream.mockReset();
    startStream.mockImplementation(async ({ mediaPublicId }) => ({
        isOk: () => true,
        result: { downloadPublicId: "of-" + mediaPublicId },
    }));
    queue.set(song);
    setRockIt({
        http: { waitForStream, startStream },
        queueManager: queue,
        notificationManager: { notifyError },
        vocabularyManager: {
            vocabulary: { ERROR_STARTING_DOWNLOAD: "could not start" },
        },
        bookmarkManager: { currentMediaBookmarksAtom: { get: () => [] } },
        userManager: {
            currentTimeMsAtom: { get: () => 0 },
            sessionAtom: { get: () => undefined, listen: () => () => {} },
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

test("missing media plays while it is downloading, and the next one is prepared", async () => {
    queue.set(missing("one"), missing("two"), missing("three"));
    const player = new Player();
    waitForStream.mockResolvedValueOnce(ready("preparing"));
    waitForStream.mockResolvedValue(ready("live"));
    player.play();
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(player.loads).toEqual([getLiveStreamUrl("of-one")]);
    const requested = () =>
        startStream.mock.calls.map(([request]) => request.mediaPublicId);
    expect(requested()).toEqual(["one", "two"]);

    queue.setQueueMediaId(1);
    player.play();
    await vi.waitFor(() => expect(player.loads).toHaveLength(2));
    expect(player.loads[1]).toBe(getLiveStreamUrl("of-two"));
    await vi.waitFor(() =>
        expect(requested()).toEqual(["one", "two", "two", "three"])
    );
    expect(notifyError).not.toHaveBeenCalled();
});

test("skipping away from a download that is being prepared does not wait for it", async () => {
    queue.set(missing("one"), missing("two"));
    const player = new Player();
    let answer: (value: unknown) => void = () => {};
    waitForStream.mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve))
    );
    waitForStream.mockResolvedValue(ready("live"));
    player.play();
    await vi.waitFor(() => expect(waitForStream).toHaveBeenCalledTimes(1));
    queue.setQueueMediaId(1);
    player.play();
    await vi.waitFor(() => expect(player.playing).toBe(true));
    answer(ready("live"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(player.loads).toEqual([getLiveStreamUrl("of-two")]);
});

test("media is only downloaded once somebody wants to hear it", async () => {
    queue.set(missing("one"));
    const player = new Player();
    await player.setMedia(true);
    expect(startStream).not.toHaveBeenCalled();

    waitForStream.mockResolvedValue(ready("live"));
    player.play();
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(startStream).toHaveBeenCalledTimes(1);
});

test("a download that fails is reported and the next item plays soon after", async () => {
    vi.useFakeTimers();
    try {
        queue.set(missing("one"), { ...song, publicId: "two" });
        const player = new Player();
        waitForStream.mockResolvedValue(ready("failed"));
        player.play();
        await vi.advanceTimersByTimeAsync(0);
        expect(notifyError).toHaveBeenCalledWith("could not start");
        expect(player.playing).toBe(false);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(queue.currentMedia.publicId).toBe("two");
        expect(player.playing).toBe(true);
        expect(player.loads).toEqual(["https://files.test/two"]);
    } finally {
        vi.useRealTimers();
    }
});

test("a video is heard first and shows its picture once it is complete", async () => {
    queue.set(missing("film", "video"));
    const player = new Player();
    player.init();
    waitForStream.mockResolvedValue(ready("live"));
    player.play();
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(player.kinds).toEqual(["audio"]);

    player.position = 42;
    queue.complete("film");
    await vi.waitFor(() => expect(player.kinds).toEqual(["audio", "video"]));
    await vi.waitFor(() => expect(player.position).toBe(42));
    await vi.waitFor(() => expect(player.playing).toBe(true));
});

test("a download that is already complete plays as an ordinary file", async () => {
    queue.set(missing("film", "video"));
    const player = new Player();
    waitForStream.mockResolvedValue(ready("complete"));
    player.play();
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(queue.refreshed).toEqual(["film"]);
    expect(player.kinds).toEqual(["video"]);
    expect(player.loads).toEqual(["https://files.test/film"]);
});
