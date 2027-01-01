/* eslint @typescript-eslint/explicit-function-return-type: "off" */
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
    stdin: {
        contents: `export {MediaPlayerManager} from './lib/managers/mediaPlayerManager';
 export {setRockIt} from '../../packages/shared/src/rockit/rockitRef';
 export {transitionDuration} from './lib/audio/transitionMixer';`,
        resolveDir: new URL("../", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "module",
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
    plugins: [
        {
            name: "offline",
            setup(b) {
                b.onResolve(
                    {
                        filter: /^(?:@\/lib\/offline\/store|\.\.\/offline\/store|@rockit\/platform-browser\/offline\/store)$/,
                    },
                    () => ({
                        path: "offline",
                        namespace: "mock",
                    })
                );
                b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
                    contents:
                        "export const resolveOfflineAudioUrl=(...args)=>globalThis.offlineLookup?.(...args)??Promise.resolve(undefined);",
                }));
            },
        },
    ],
});
async function flush() {
    for (let i = 0; i < 40; i++) await Promise.resolve();
}
function setup({
    connected = false,
    sameAlbum = false,
    browserLifecycle = true,
    initializePlayer = true,
    offlineLookup,
    boundsFetch,
} = {}) {
    let level = 0.3,
        serial = 0,
        repeat = "OFF",
        session = { normalizeLoudness: true };
    const sessionListeners = new Set();
    const messages = [],
        handlers = new Map(),
        timers = new Map(),
        timeoutDue = new Map();
    let clock = 0,
        wallOffset = 0;
    class Param {
        value = 1;
        curves = [];
        cancelScheduledValues() {
            this.curves = [];
        }
        setValueAtTime(v) {
            this.value = v;
        }
        setValueCurveAtTime(curve, at, seconds) {
            this.curves.push({ curve, at, seconds });
        }
    }
    class Node {
        gain = new Param();
        frequency = new Param();
        Q = new Param();
        connect() {}
        disconnect() {}
        getFloatTimeDomainData(a) {
            a.fill(level);
        }
    }
    const sources = new WeakSet();
    class Context {
        state = "running";
        currentTime = 0;
        destination = new Node();
        createGain() {
            return new Node();
        }
        createAnalyser() {
            return new Node();
        }
        createBiquadFilter() {
            return new Node();
        }
        createMediaElementSource(el) {
            assert.ok(!sources.has(el), "duplicate source");
            sources.add(el);
            return new Node();
        }
        resume() {
            return Promise.resolve();
        }
    }
    class Element {
        paused = true;
        currentTime = 0;
        duration = 60;
        readyState = 4;
        muted = false;
        volume = 1;
        src = "";
        srcObject = null;
        style = {};
        buffered = { length: 1, start: () => 0, end: () => 10 };
        playCalls = 0;
        play() {
            this.playCalls++;
            this.paused = false;
            this.onplaying?.();
            return Promise.resolve();
        }
        pause() {
            this.paused = true;
            this.onpause?.();
        }
        load() {}
        setAttribute(n, v) {
            this[n] = v;
        }
        hasAttribute(n) {
            return n === "src" && !!this.src;
        }
        removeAttribute(n) {
            if (n === "src") this.src = "";
        }
    }
    const documentListeners = new Map();
    const document = {
        hidden: false,
        createElement: () => new Element(),
        addEventListener(name, handler) {
            if (!documentListeners.has(name))
                documentListeners.set(name, new Set());
            documentListeners.get(name).add(handler);
        },
        removeEventListener(name, handler) {
            documentListeners.get(name)?.delete(handler);
        },
        getElementById: () => null,
        body: { appendChild() {} },
    };
    const storage = new Map();
    const ctx = vm.createContext({
        process: { env: {} },
        window: {
            localStorage: {
                setItem: (k, v) => storage.set(k, v),
                getItem: (k) => storage.get(k),
            },
        },
        document,
        navigator: { userAgent: "iPhone" },
        Audio: Element,
        AudioContext: Context,
        HTMLMediaElement: { HAVE_CURRENT_DATA: 2 },
        console,
        URL,
        Date: class extends Date {
            static now() {
                return Date.now() + wallOffset;
            }
        },
        AbortSignal,
        fetch: boundsFetch,
        offlineLookup,
        setInterval: (fn) => {
            timers.set(++serial, fn);
            return serial;
        },
        clearInterval: (id) => timers.delete(id),
        setTimeout: (fn, delay = 0) => {
            timers.set(++serial, fn);
            timeoutDue.set(serial, clock + delay);
            return serial;
        },
        clearTimeout: (id) => {
            timers.delete(id);
            timeoutDue.delete(id);
        },
    });
    vm.runInContext(outputFiles[0].text, ctx);
    const { MediaPlayerManager, setRockIt, transitionDuration } = ctx.module;
    const items = ["a", "b", "c"].map((id, i) => ({
        queueMediaId: i + 1,
        media: {
            type: "song",
            publicId: id,
            audioUrl: "https://test/" + id,
            duration_ms: 60000,
            downloaded: true,
            album: { publicId: sameAlbum ? "album" : id },
        },
    }));
    const queue = {
        queue: items,
        queueAtom: { listen: () => () => {} },
        currentMediaAtom: { listen: () => () => {} },
        currentQueueMediaId: 1,
        currentMedia: items[0].media,
        get currentQueueItem() {
            return items.find(
                (item) => item.queueMediaId === this.currentQueueMediaId
            );
        },
        get hasCurrentTimeBounds() {
            const item = this.currentQueueItem;
            return item?.startTimeMs != null || item?.endTimeMs != null;
        },
        peekNextQueueItem() {
            return items[this.currentQueueMediaId % items.length];
        },
        setQueueMediaId(id) {
            this.currentQueueMediaId = id;
            this.currentMedia = items[id - 1].media;
        },
    };
    const player = new MediaPlayerManager();
    setRockIt({
        queueManager: queue,
        webSocketManager: {
            isConnected: connected,
            onMessage: (n, fn) => {
                assert.equal(handlers.has(n), false);
                handlers.set(n, fn);
            },
            offMessage: (n, fn) => {
                if (handlers.get(n) === fn) handlers.delete(n);
            },
            sendCurrentMedia: (d) => messages.push({ kind: "current", ...d }),
            sendMediaEnded: (d) => messages.push({ kind: "ended", ...d }),
            sendCurrentTime() {},
            sendSeek() {},
        },
        userManager: {
            queueTypeAtom: { get: () => "SORTED" },
            repeatModeAtom: { get: () => repeat },
            sessionAtom: {
                get: () => session,
                listen(fn) {
                    sessionListeners.add(fn);
                    return () => sessionListeners.delete(fn);
                },
            },
        },
        bookmarkManager: { currentMediaBookmarksAtom: { get: () => [] } },
        notificationManager: { notifyError() {} },
        vocabularyManager: {
            vocabulary: { ERROR_LOADING_MEDIA_FILE: "file unavailable" },
        },
    });
    if (initializePlayer) player.init();
    if (browserLifecycle) player.startBrowserLifecycle();
    return {
        document,
        documentListeners,
        player,
        queue,
        timers,
        advanceWallTime(ms) {
            wallOffset += ms;
        },
        async advanceTime(ms) {
            const target = clock + ms;
            while (true) {
                const next = [...timeoutDue]
                    .filter(([, due]) => due <= target)
                    .sort((a, b) => a[1] - b[1])[0];
                if (!next) break;
                const [id, due] = next;
                clock = due;
                const fn = timers.get(id);
                timeoutDue.delete(id);
                timers.delete(id);
                fn();
                await flush();
            }
            clock = target;
        },
        handlers,
        messages,
        transitionDuration,
        setLevel: (v) => {
            level = v;
        },
        setRepeat: (v) => {
            repeat = v;
        },
        setSession(value) {
            session = value;
            for (const fn of sessionListeners) fn(value);
        },
        sessionListenerCount: () => sessionListeners.size,
        async grant() {
            const data = messages.filter((m) => m.kind === "current").at(-1);
            assert.ok(data);
            for (const fn of handlers.values())
                if (fn.constructor.name === "AsyncFunction")
                    await fn({ ...data, isPlaybackOwner: true });
            await flush();
        },
    };
}
async function start(env) {
    env.player.configureTransitions({ enabled: true, preserveAlbum: false });
    await env.player.setMedia();
    env.player.play();
    await flush();
    if (!env.player.playingAtom.get()) await env.grant();
    await flush();
}
async function approachEnd(env) {
    const old = env.player.audioElement;
    for (let t = 40; t < 57; t += 0.25) {
        env.setLevel(t < 48 ? 0.3 : 0.03);
        old.currentTime = t;
        old.ontimeupdate();
    }
    await flush();
    return old;
}

for (const seconds of [5, 6])
    test(
        "custom " +
            seconds +
            "-second overlap starts at the requested time without energy history",
        async () => {
            const e = setup();
            await start(e);
            e.player.configureTransitions({ maxSeconds: seconds });
            assert.equal(
                e.player.transitionSettingsAtom.get().maxSeconds,
                seconds
            );
            const old = e.player.audioElement;
            old.currentTime = 60 - seconds - 0.25;
            old.ontimeupdate();
            await flush();
            assert.equal(e.queue.currentQueueMediaId, 1);
            old.currentTime = 60 - seconds;
            old.ontimeupdate();
            await flush();
            assert.equal(e.queue.currentQueueMediaId, 2);
            const deck = e.player._mixer._decks.get(old);
            assert.equal(deck.high.gain.curves.at(-1).seconds, seconds);
            e.player.pause();
        }
    );
test("long overlaps respect short incoming tracks and require enough buffered audio", async () => {
    const e = setup();
    await start(e);
    e.player.configureTransitions({ maxSeconds: 20 });
    const old = e.player.audioElement;
    const incoming = e.player._preloadAudio;
    incoming.duration = 12;
    incoming.buffered = { length: 1, start: () => 0, end: () => 5 };
    old.currentTime = 54;
    old.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 1);
    incoming.buffered = { length: 1, start: () => 0, end: () => 8 };
    old.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 2);
    const deck = e.player._mixer._decks.get(old);
    assert.equal(deck.high.gain.curves.at(-1).seconds, 6);
    e.player.pause();
});
test("handoff promotes buffered audio once and preserves the outgoing tail", async () => {
    const e = setup();
    await start(e);
    const old = await approachEnd(e);
    assert.equal(e.queue.currentQueueMediaId, 2);
    assert.notEqual(e.player.audioElement, old);
    assert.equal(old.paused, false);
    assert.equal(e.player.audioElement.paused, false);
    assert.equal(e.player.audioElement.src, "https://test/b");
    assert.equal(e.messages.filter((m) => m.kind === "ended").length, 1);
    const revision = e.player.nativePlaybackRevisionAtom.get();
    const incoming = e.player.audioElement;
    const playCalls = incoming.playCalls;
    old.onended();
    assert.ok(e.player.nativePlaybackRevisionAtom.get() > revision);
    const afterEnd = e.player.nativePlaybackRevisionAtom.get();
    old.onemptied();
    assert.ok(e.player.nativePlaybackRevisionAtom.get() > afterEnd);
    assert.equal(e.queue.currentQueueMediaId, 2);
    assert.equal(old.paused, true);
    assert.equal(incoming.paused, false);
    assert.equal(incoming.playCalls, playCalls);
    assert.equal(e.player.playingAtom.get(), true);
    e.player.pause();
});
test("incoming awaits server grant and revocation pauses both decks", async () => {
    const e = setup({ connected: true });
    await start(e);
    const old = await approachEnd(e);
    assert.equal(e.queue.currentQueueMediaId, 2);
    assert.equal(old.paused, false);
    assert.equal(e.player.audioElement.paused, true);
    await e.grant();
    assert.equal(e.player.audioElement.paused, false);
    for (const fn of e.handlers.values())
        if (fn.constructor.name === "AsyncFunction")
            await fn({ isPlaybackOwner: false });
    assert.equal(old.paused, true);
    assert.equal(e.player.audioElement.paused, true);
});
for (const action of ["pause", "seek", "skip", "disable"])
    test(`${action} cancels the outgoing deck`, async () => {
        const e = setup();
        await start(e);
        const old = await approachEnd(e);
        if (action === "pause") e.player.pause();
        if (action === "seek") e.player.setCurrentTime(20, false);
        if (action === "skip") {
            e.queue.setQueueMediaId(3);
            await e.player.setMedia();
            e.player.play();
            await flush();
        }
        if (action === "disable")
            e.player.configureTransitions({ enabled: false });
        assert.equal(old.paused, true);
        if (action === "skip")
            assert.equal(e.player.audioElement.src, "https://test/c");
        e.player.pause();
    });
test("album protection, insufficient buffering and repeat-one avoid early handoff", async () => {
    for (const mode of ["album", "buffer", "repeat", "remote"]) {
        const e = setup({ sameAlbum: true });
        await start(e);
        if (mode === "album")
            e.player.configureTransitions({ preserveAlbum: true });
        if (mode === "buffer") e.player._preloadAudio.buffered = { length: 0 };
        if (mode === "repeat") e.setRepeat("ONE");
        if (mode === "remote") e.player._syncOwner = false;
        const old = await approachEnd(e);
        assert.equal(e.queue.currentQueueMediaId, 1, mode);
        assert.equal(e.player.audioElement, old);
        e.player.pause();
    }
});
test("disabled mode restores a native element at the next track", async () => {
    const e = setup();
    await start(e);
    const first = e.player.audioElement;
    e.player.configureTransitions({ enabled: false });
    e.queue.setQueueMediaId(2);
    await e.player.setMedia();
    assert.notEqual(e.player.audioElement, first);
    assert.equal(e.player.audioElement.crossOrigin, undefined);
    e.player.pause();
});

test("initial waiting retains the tail; an audible stall stops it", async () => {
    const e = setup({ connected: true });
    await start(e);
    const old = await approachEnd(e);
    e.player.audioElement.onwaiting();
    assert.equal(old.paused, false);
    await e.grant();
    e.player.audioElement.onwaiting();
    assert.equal(old.paused, true);
    assert.equal(e.queue.currentQueueMediaId, 2);
    e.player.pause();
});

test("a late server grant after the outgoing end does not skip twice", async () => {
    const e = setup({ connected: true });
    await start(e);
    const old = await approachEnd(e);
    old.onended();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 2);
    await e.grant();
    assert.equal(e.player.audioElement.paused, false);
    assert.equal(e.messages.filter((m) => m.kind === "ended").length, 1);
    e.player.pause();
});

test("the retired deck preloads the following song and supports another handoff", async () => {
    const e = setup();
    await start(e);
    const first = await approachEnd(e);
    first.onended();
    await flush();
    assert.equal(e.player._preloadAudio.src, "https://test/c");
    const second = await approachEnd(e);
    assert.equal(e.queue.currentQueueMediaId, 3);
    assert.equal(second.paused, false);
    assert.equal(e.messages.filter((m) => m.kind === "ended").length, 2);
    e.player.pause();
});

test("a routed stream error retries once on a native element", async () => {
    const e = setup();
    await start(e);
    const routed = e.player.audioElement;
    routed.onerror(new Error("CORS rejected"));
    const native = e.player.audioElement;
    assert.notEqual(native, routed);
    assert.equal(native.src, "https://test/a");
    assert.equal(native.crossOrigin, undefined);
    native.onloadedmetadata();
    await flush();
    assert.equal(native.paused, false);
    assert.equal(e.queue.currentQueueMediaId, 1);
    e.player.pause();
});

test("videos retain native background audio when transitions are enabled", async () => {
    const e = setup();
    await start(e);
    const previous = e.player.audioElement;
    e.queue.currentMedia = {
        type: "video",
        publicId: "video",
        downloaded: true,
        audioUrl: "https://test/audio",
        videoUrl: "https://test/video",
        duration_ms: 60000,
    };
    e.queue.currentQueueMediaId = 7;
    await e.player.setMedia();
    assert.notEqual(e.player.audioElement, previous);
    assert.equal(e.player.audioElement.crossOrigin, undefined);
    assert.equal(e.player.audioElement.src, "https://test/audio");
    e.player.pause();
});

test("file errors wait before skipping, also to missing songs, and stop a failed-file loop", async () => {
    const e = setup();
    e.queue.queueIdentity = {};
    e.queue.lastNavigationDirection = 1;
    e.queue.queue[1].media.downloaded = false;
    const played = [];
    let pauses = 0;
    e.player.play = () => played.push(e.queue.currentQueueMediaId);
    e.player.pause = () => pauses++;
    e.player._playRequested = true;
    const timerCount = e.timers.size;
    e.player._handleMediaError();
    assert.deepEqual(played, []);
    assert.equal(e.queue.currentQueueMediaId, 1);
    assert.equal(e.timers.size, timerCount + 1);
    await e.advanceTime(59_999);
    assert.deepEqual(played, []);
    await e.advanceTime(1);
    // The player downloads a missing song when its turn comes.
    assert.deepEqual(played, [2]);
    assert.equal(e.timers.size, timerCount);
    e.player._handleMediaError();
    await e.advanceTime(60_000);
    assert.deepEqual(played, [2, 3]);
    e.player._handleMediaError();
    assert.deepEqual(played, [2, 3]);
    assert.equal(pauses, 1);
});
test("backward error navigation waits before skipping in the correct direction", async () => {
    const e = setup();
    e.queue.queueIdentity = {};
    e.queue.lastNavigationDirection = -1;
    e.queue.setQueueMediaId(3);
    e.queue.queue[1].media.downloaded = false;
    const played = [];
    e.player.play = () => played.push(e.queue.currentQueueMediaId);
    e.player._playRequested = true;
    e.player._handleMediaError();
    await e.advanceTime(59_999);
    assert.deepEqual(played, []);
    assert.equal(e.queue.currentQueueMediaId, 3);
    await e.advanceTime(1);
    assert.deepEqual(played, [2]);
});

for (const action of [
    "pause",
    "selection",
    "queue replacement",
    "playback replacement",
])
    test(`delayed file-error navigation yields to ${action}`, async () => {
        const e = setup();
        e.queue.queueIdentity = {};
        e.queue.lastNavigationDirection = 1;
        e.player._playRequested = true;
        let plays = 0;
        e.player.play = () => plays++;
        e.player._handleMediaError();
        if (action === "pause") e.player.pause();
        if (action === "selection") e.queue.setQueueMediaId(3);
        if (action === "queue replacement") e.queue.queueIdentity = {};
        if (action === "playback replacement")
            e.player._playbackId = "replacement";
        const selectedId = e.queue.currentQueueMediaId;
        await e.advanceTime(60_000);
        assert.equal(e.queue.currentQueueMediaId, selectedId);
        assert.equal(plays, 0);
    });

test("repeat-one file errors retry the same song after one second", async () => {
    const e = setup();
    e.queue.queueIdentity = {};
    e.player._playRequested = true;
    e.setRepeat("ONE");
    let loads = 0,
        plays = 0;
    e.player.setMedia = async () => loads++;
    e.player.play = () => plays++;
    e.player._handleMediaError();
    await e.advanceTime(999);
    assert.equal(loads, 0);
    await e.advanceTime(1);
    assert.equal(loads, 1);
    assert.equal(plays, 1);
    assert.equal(e.queue.currentQueueMediaId, 1);
});

test("native resource duration keeps the playback clock moving beyond catalog length", async () => {
    const e = setup();
    await start(e);
    const audio = e.player.audioElement;
    audio.duration = 315;
    audio.onloadedmetadata();
    assert.equal(e.player.durationAtom.get(), 315);
    audio.currentTime = 305;
    audio.ontimeupdate();
    assert.equal(e.player.currentTime, 305);
    audio.duration = 320;
    audio.ondurationchange();
    assert.equal(e.player.durationAtom.get(), 320);
    e.player.pause();
});

test("player construction installs no visibility listener; the shell balances browser setup and cleanup", () => {
    const e = setup({ browserLifecycle: false, initializePlayer: false });
    assert.equal(e.documentListeners.get("visibilitychange")?.size ?? 0, 0);
    e.player.startBrowserLifecycle();
    e.player.startBrowserLifecycle();
    assert.equal(e.documentListeners.get("visibilitychange").size, 1);
    e.player.stopBrowserLifecycle();
    e.player.stopBrowserLifecycle();
    assert.equal(e.documentListeners.get("visibilitychange").size, 0);
    e.player.startBrowserLifecycle();
    assert.equal(e.documentListeners.get("visibilitychange").size, 1);
    e.player.stopBrowserLifecycle();
});

test("visibility cleanup cancels iOS ended polling and late callbacks cannot advance playback", () => {
    const e = setup({ initializePlayer: false });
    const handler = [...e.documentListeners.get("visibilitychange")][0];
    e.document.hidden = true;
    handler();
    assert.equal(e.timers.size, 1);
    const poll = [...e.timers.values()][0];
    const audio = e.player.audioElement;
    audio.paused = false;
    audio.currentTime = audio.duration;
    let ended = 0;
    e.player.onNativeEnded = () => ended++;
    e.player.stopBrowserLifecycle();
    assert.equal(e.timers.size, 0);
    poll();
    handler();
    assert.equal(ended, 0);
    assert.equal(e.timers.size, 0);
    assert.equal(audio.paused, false);
    e.player.startBrowserLifecycle();
    assert.equal(e.timers.size, 0);
    handler();
    assert.equal(e.timers.size, 1);
    poll();
    assert.equal(ended, 0);
    e.document.hidden = false;
    e.player.activateTransitionsOnGesture = () => {};
    e.player.preloadNextTrack = async () => {};
    handler();
    assert.equal(e.timers.size, 0);
    e.player.stopBrowserLifecycle();
});

test("autoplay retries have one gesture owner and cannot play after cleanup or supersession", () => {
    const e = setup({ initializePlayer: false });
    const player = e.player,
        audio = player.audioElement;
    player._playRequested = true;
    player._syncOwner = true;
    player._retryPlayOnGesture("audio");
    const old = [...e.documentListeners.get("pointerup")][0];
    player._retryPlayOnGesture("audio");
    assert.equal(e.documentListeners.get("pointerup").size, 1);
    assert.equal(e.documentListeners.get("keydown").size, 1);
    old();
    assert.equal(audio.playCalls, 0);
    assert.equal(e.documentListeners.get("pointerup").size, 1);
    const current = [...e.documentListeners.get("pointerup")][0];
    current();
    assert.equal(audio.playCalls, 1);
    assert.equal(e.documentListeners.get("pointerup").size, 0);
    assert.equal(e.documentListeners.get("keydown").size, 0);
    audio.paused = true;
    player._retryPlayOnGesture("audio");
    const late = [...e.documentListeners.get("pointerup")][0];
    player.stopBrowserLifecycle();
    late();
    assert.equal(audio.playCalls, 1);
    assert.equal(e.documentListeners.get("pointerup").size, 0);
    player._retryPlayOnGesture("audio");
    assert.equal(e.documentListeners.get("pointerup").size, 0);
    player.startBrowserLifecycle();
    late();
    assert.equal(audio.playCalls, 1);
    player.stopBrowserLifecycle();
});

test("shared player synchronization balances socket and visibility handlers across restarts", () => {
    const e = setup();
    e.player.init();
    assert.equal(e.handlers.size, 2);
    assert.equal(e.documentListeners.get("visibilitychange").size, 2);
    e.player.stopSynchronization();
    e.player.stopSynchronization();
    assert.equal(e.handlers.size, 0);
    assert.equal(e.documentListeners.get("visibilitychange").size, 1);
    e.player.init();
    e.player.init();
    assert.equal(e.handlers.size, 2);
    assert.equal(e.documentListeners.get("visibilitychange").size, 2);
    e.player.stopSynchronization();
    e.player.stopBrowserLifecycle();
    assert.equal(e.documentListeners.get("visibilitychange").size, 0);
});

test("old ownership callbacks cannot pause or resume a restarted synchronization scope", async () => {
    const e = setup();
    const old = e.handlers.get("current_media");
    e.player._playbackId = "same";
    const pending = old({ isPlaybackOwner: true, playbackId: "same" });
    e.player.stopSynchronization();
    e.player.init();
    e.player._syncOwner = false;
    await pending;
    assert.equal(e.player._syncOwner, false);
    e.player.audioElement.paused = false;
    await old({ isPlaybackOwner: false, playbackId: "same" });
    assert.equal(e.player.audioElement.paused, false);
    assert.equal(e.player.audioElement.playCalls, 0);
    e.player.stopSynchronization();
    e.player.stopBrowserLifecycle();
});

test("pending media-load acknowledgements and remote clocks cannot cross synchronization cleanup", async () => {
    const e = setup();
    let finish;
    e.player._playbackId = "same";
    e.player._pendingPlaybackId = "same";
    e.player._mediaLoadPromise = new Promise((resolve) => {
        finish = resolve;
    });
    const pending = e.handlers.get("current_media")({
        isPlaybackOwner: true,
        playbackId: "same",
    });
    const oldTime = e.handlers.get("current_time");
    await flush();
    e.player.stopSynchronization();
    e.player.init();
    e.player._syncOwner = false;
    finish();
    await pending;
    assert.equal(e.player.audioElement.playCalls, 0);
    const message = {
        mediaPublicId: "a",
        queueMediaId: 1,
        playbackId: "same",
        currentTimeMs: 7000,
    };
    oldTime(message);
    assert.equal(e.player.currentTime, 0);
    e.handlers.get("current_time")(message);
    assert.equal(e.player.currentTime, 7);
    e.player.stopSynchronization();
    e.player.stopBrowserLifecycle();
});

function pendingResult() {
    let resolve;
    const promise = new Promise((yes) => {
        resolve = yes;
    });
    return { promise, resolve };
}

test("cleanup rejects a late source lookup without installing or playing it", async () => {
    const e = setup(),
        lookup = pendingResult();
    e.player.resolveMediaUriAsync = () => lookup.promise;
    e.player.play();
    await flush();
    assert.equal(e.player._loadingPlayback, true);
    e.player.stopSynchronization();
    e.player.stopBrowserLifecycle();
    lookup.resolve("https://test/stale");
    await flush();
    assert.equal(e.player.audioElement.src, "");
    assert.equal(e.player.audioElement.playCalls, 0);
    assert.equal(e.player._loadingPlayback, false);
});

test("an interrupted source load restarts without waiting for the old lookup", async () => {
    const e = setup(),
        reads = [];
    e.player.resolveMediaUriAsync = () => {
        const read = pendingResult();
        reads.push(read);
        return read.promise;
    };
    e.player.play();
    await flush();
    assert.equal(reads.length, 1);
    e.player.stopSynchronization();
    e.player.stopBrowserLifecycle();
    e.player.init();
    e.player.startBrowserLifecycle();
    await flush();
    assert.equal(reads.length, 2);
    reads[0].resolve("https://test/obsolete");
    await flush();
    assert.equal(e.player._loadingPlayback, true);
    assert.equal(e.player.audioElement.src, "");
    reads[1].resolve("https://test/fresh");
    await flush();
    assert.equal(e.player.audioElement.src, "https://test/fresh");
    assert.equal(e.player.audioElement.playCalls, 1);
    assert.equal(e.player._loadingPlayback, false);
    e.player.pause();
});

test("a replaced queue or logout cannot resume an interrupted source load", async () => {
    for (const sameId of [false, true]) {
        const e = setup(),
            lookup = pendingResult();
        let reads = 0;
        e.player.resolveMediaUriAsync = () => {
            reads++;
            return lookup.promise;
        };
        e.player.play();
        await flush();
        e.player.stopSynchronization();
        e.player.pause();
        if (sameId) e.queue.currentMedia = { ...e.queue.currentMedia };
        else e.queue.setQueueMediaId(2);
        e.player.init();
        await flush();
        lookup.resolve("https://test/old-account");
        await flush();
        assert.equal(reads, 1);
        assert.equal(e.player.audioElement.src, "");
        assert.equal(e.player.audioElement.playCalls, 0);
    }
});

test("cleanup during native loading rejects post-load seek, volume and post-load hooks", async () => {
    const e = setup(),
        native = pendingResult();
    const effects = [];
    e.player.loadNativeSource = () => native.promise;
    e.player.setNativeVolume = () => effects.push("volume");
    e.player.seekNative = () => effects.push("seek");
    e.player.afterMediaLoadedAsync = async () => effects.push("after");
    const loading = e.player.setMedia();
    await flush();
    e.player.stopSynchronization();
    native.resolve();
    await loading;
    assert.deepEqual(effects, []);
});

test("cleanup and a later play cannot revive an old delayed file-error skip", async () => {
    const e = setup();
    e.queue.queueIdentity = {};
    e.queue.lastNavigationDirection = 1;
    e.player._playRequested = true;
    e.player._handleMediaError();
    const old = [...e.timers.values()][0];
    e.player.stopSynchronization();
    assert.equal(e.timers.size, 0);
    e.player.init();
    e.player._playRequested = true;
    old();
    assert.equal(e.queue.currentQueueMediaId, 1);
    assert.equal(e.player.audioElement.playCalls, 0);
});

test("repeat-one errors share one cancellable retry timer", async () => {
    const e = setup();
    e.queue.queueIdentity = {};
    e.player._playRequested = true;
    e.setRepeat("ONE");
    e.player._handleMediaError();
    const old = [...e.timers.values()][0];
    e.player._handleMediaError();
    assert.equal(e.timers.size, 1);
    old();
    e.player.pause();
    assert.equal(e.timers.size, 0);
    await e.advanceTime(1000);
    assert.equal(e.player.audioElement.playCalls, 0);
});

test("late toggle and audio-only continuations cannot affect a different selected item", async () => {
    for (const mode of ["toggle", "audio-only"]) {
        const e = setup(),
            loading = pendingResult();
        e.player.setMedia = () => loading.promise;
        let plays = 0,
            seeks = 0;
        e.player.play = () => plays++;
        e.player.setCurrentTime = () => seeks++;
        if (mode === "audio-only") {
            e.queue.currentMedia = {
                type: "video",
                publicId: "video",
                audioUrl: "https://test/audio",
                videoUrl: "https://test/video",
            };
            e.player._playingAtom.set(true);
        }
        const pending =
            mode === "toggle"
                ? e.player._togglePlayPauseOrSetMedia()
                : e.player.setAudioOnly(true);
        e.queue.setQueueMediaId(2);
        loading.resolve();
        await pending;
        assert.equal(plays + seeks, 0);
    }
});

test("late autoplay completion cannot change a restarted player's playing state", async () => {
    const e = setup(),
        autoplay = pendingResult();
    e.queue.setQueueMediaId(3);
    e.queue.queueIdentity = {};
    e.queue.startAutoplayAsync = () => autoplay.promise;
    e.player._playbackMediaId = "c";
    e.player._playbackQueueId = 3;
    e.player._syncOwner = true;
    e.player._playRequested = true;
    e.player._playingAtom.set(true);
    e.player._handleEnded();
    e.player.stopSynchronization();
    e.player.init();
    autoplay.resolve(false);
    await flush();
    assert.equal(e.player.playingAtom.get(), true);
    assert.equal(e.player.audioElement.playCalls, 0);
});

test("rapid cleanup/restart cycles retain a single interrupted-load recovery", async () => {
    const e = setup(),
        reads = [];
    e.player.resolveMediaUriAsync = () => {
        const read = pendingResult();
        reads.push(read);
        return read.promise;
    };
    e.player.play();
    await flush();
    for (let i = 0; i < 3; i++) {
        e.player.stopSynchronization();
        e.player.init();
    }
    await flush();
    assert.equal(reads.length, 2);
    reads[1].resolve("https://test/resumed");
    await flush();
    assert.equal(e.player.audioElement.src, "https://test/resumed");
    assert.equal(e.player.audioElement.playCalls, 1);
    reads[0].resolve("https://test/old");
    await flush();
    assert.equal(e.player.audioElement.src, "https://test/resumed");
    e.player.pause();
});

test("interrupted saved-state loading restores its position without starting playback", async () => {
    const e = setup(),
        reads = [];
    e.player.resolveMediaUriAsync = () => {
        const read = pendingResult();
        reads.push(read);
        return read.promise;
    };
    e.player._currentTimeAtom.set(8);
    const pending = e.player.setMedia(false, "remote-playback", 8000, false);
    await flush();
    e.player.stopSynchronization();
    e.player.init();
    await flush();
    reads[1].resolve("https://test/saved");
    await flush();
    assert.equal(e.player.audioElement.currentTime, 8);
    assert.equal(e.player.audioElement.playCalls, 0);
    reads[0].resolve("https://test/obsolete");
    await pending;
    assert.equal(e.queue.currentQueueMediaId, 1);
});

const boundsResponse = (status = "ready", fingerprint = "fixture") => ({
    ok: true,
    json: async () => ({
        status,
        start: 0,
        end: 59,
        duration: 60,
        fingerprint,
    }),
});

test("late bounds metadata and old finally cannot overwrite or release a replacement request", async () => {
    const reads = [];
    const e = setup({
        boundsFetch: () => {
            const read = pendingResult();
            reads.push(read);
            return read.promise;
        },
    });
    e.player.configureTransitions({ enabled: true });
    const first = e.player._prepareBounds("a");
    e.player.stopBrowserLifecycle();
    e.player.startBrowserLifecycle();
    const second = e.player._prepareBounds("a");
    assert.equal(reads.length, 2);
    reads[0].resolve(boundsResponse("ready", "stale"));
    await first;
    assert.equal(e.player._bounds.size, 0);
    assert.equal(e.player._boundsPending.size, 1);
    reads[1].resolve(boundsResponse("ready", "fresh"));
    await second;
    assert.equal(e.player._bounds.get("a").fingerprint, "fresh");
    assert.equal(e.player._boundsPending.size, 0);
    e.player.stopBrowserLifecycle();
});

test("cleanup releases bounds retry waits and prevents subsequent requests", async () => {
    let reads = 0;
    const e = setup({
        boundsFetch: async () => {
            reads++;
            return boundsResponse("pending");
        },
    });
    e.player.configureTransitions({ enabled: true });
    const preparing = e.player._prepareBounds("a");
    await flush();
    assert.equal(e.player._boundsWaits.size, 1);
    const old = [...e.timers.values()][0];
    e.player.stopBrowserLifecycle();
    await preparing;
    assert.equal(e.player._boundsWaits.size, 0);
    assert.equal(e.timers.size, 0);
    e.player.startBrowserLifecycle();
    old();
    await e.advanceTime(1000);
    assert.equal(reads, 1);
    e.player.stopBrowserLifecycle();
});

test("an offline preload lookup cannot install its URI after cleanup and restart", async () => {
    const offline = pendingResult();
    const e = setup({ offlineLookup: () => offline.promise });
    const preparing = e.player.preloadNextTrack();
    e.player.stopBrowserLifecycle();
    e.player.startBrowserLifecycle();
    offline.resolve("blob:obsolete");
    await preparing;
    assert.equal(e.player._preloadedUri, undefined);
    assert.equal(e.player._preloadAudio.src, "");
    e.player.stopBrowserLifecycle();
});

test("late native play promises cannot report playing or install retries in a restarted scope", async () => {
    for (const rejected of [false, true]) {
        const e = setup();
        let finish;
        e.player.audioElement.play = () =>
            new Promise((resolve, reject) => {
                finish = rejected
                    ? () =>
                          reject({ name: "NotAllowedError", message: "stale" })
                    : resolve;
            });
        e.player.audioElement.paused = false;
        e.player._playRequested = true;
        e.player._syncOwner = true;
        e.player.playNative("audio");
        e.player.stopBrowserLifecycle();
        e.player.startBrowserLifecycle();
        finish();
        await flush();
        assert.equal(e.player.playingAtom.get(), false);
        assert.equal(e.documentListeners.get("pointerup")?.size ?? 0, 0);
        assert.equal(e.timers.size, 0);
        e.player.stopBrowserLifecycle();
    }
});

test("foreground-video restoration abandons stale loads and retains the active handoff", async () => {
    for (const interrupt of ["none", "cleanup", "selection", "hidden"]) {
        const e = setup(),
            loaded = pendingResult();
        e.queue.currentMedia = {
            type: "video",
            publicId: "video",
            audioUrl: "https://test/audio",
            videoUrl: "https://test/video",
        };
        e.player.audioElement.currentTime = 5;
        e.player._playRequested = true;
        e.player.loadNativeSource = () => loaded.promise;
        const restoring = e.player._restoreForegroundVideo();
        if (interrupt === "cleanup") {
            e.player.stopBrowserLifecycle();
            e.player.startBrowserLifecycle();
        }
        if (interrupt === "selection") e.queue.setQueueMediaId(2);
        if (interrupt === "hidden") e.document.hidden = true;
        loaded.resolve();
        await restoring;
        assert.equal(
            e.player.videoElement.playCalls,
            interrupt === "none" ? 1 : 0
        );
        assert.equal(
            e.player.videoElement.currentTime,
            interrupt === "none" ? 5 : 0
        );
        e.player.stopBrowserLifecycle();
    }
});

test("browser cleanup cancels the outgoing blend and timers while the active deck continues", async () => {
    const e = setup();
    await start(e);
    const outgoing = await approachEnd(e),
        active = e.player.audioElement;
    assert.equal(active.paused, false);
    e.player.stopBrowserLifecycle();
    assert.equal(active.paused, false);
    assert.equal(outgoing.paused, true);
    assert.equal(e.timers.size, 0);
    const selected = e.queue.currentQueueMediaId;
    active.currentTime = 59;
    active.ontimeupdate();
    assert.equal(e.queue.currentQueueMediaId, selected);
    e.player.startBrowserLifecycle();
    await flush();
    assert.equal(e.player.audioElement, active);
    assert.equal(active.paused, false);
    e.player.pause();
    e.player.stopBrowserLifecycle();
});

test("foreground recovery retires an expired transition even when timers and the audio clock were suspended", async () => {
    for (const expiration of ["wall clock", "audible end"]) {
        const e = setup();
        await start(e);
        const outgoing = await approachEnd(e),
            active = e.player.audioElement;
        active.currentTime = 12;
        const playCalls = active.playCalls;
        e.document.hidden = true;
        for (const listener of e.documentListeners.get("visibilitychange"))
            listener();
        e.player._mixer._context.state = "suspended";
        if (expiration === "wall clock") e.advanceWallTime(30_000);
        else outgoing.currentTime = e.player._outgoingEnd;
        e.document.hidden = false;
        for (const listener of e.documentListeners.get("visibilitychange"))
            listener();
        await flush();
        assert.equal(outgoing.paused, true, expiration);
        assert.equal(outgoing.muted, true, expiration);
        assert.equal(e.player._outgoing, undefined);
        assert.equal(e.player.audioElement, active);
        assert.equal(active.paused, false);
        assert.equal(active.currentTime, 12);
        assert.equal(active.playCalls, playCalls);
        assert.equal(e.queue.currentQueueMediaId, 2);
        assert.equal(e.messages.filter((m) => m.kind === "ended").length, 1);
        e.player.pause();
        e.player.stopBrowserLifecycle();
    }
});

test("a quick foreground return preserves a valid crossfade and retires its tail normally", async () => {
    const e = setup();
    await start(e);
    const outgoing = await approachEnd(e),
        active = e.player.audioElement;
    e.document.hidden = false;
    for (const listener of e.documentListeners.get("visibilitychange"))
        listener();
    assert.equal(outgoing.paused, false);
    assert.equal(active.paused, false);
    assert.equal(e.player._outgoing, outgoing);
    await e.advanceTime(4000);
    assert.equal(outgoing.paused, true);
    assert.equal(outgoing.muted, true);
    assert.equal(e.player.audioElement, active);
    assert.equal(active.paused, false);
    assert.equal(e.queue.currentQueueMediaId, 2);
    e.player.pause();
    e.player.stopBrowserLifecycle();
});

test("a retired deck cannot resume behind the selected song after a manual skip", async () => {
    const e = setup();
    await start(e);
    const retired = e.player.audioElement;
    e.queue.setQueueMediaId(2);
    await e.player.setMedia();
    e.player.play();
    await flush();
    const active = e.player.audioElement;
    assert.notEqual(retired, active);
    active.currentTime = 15;
    const revision = e.player.nativePlayingRevisionAtom.get();
    retired.muted = false;
    await retired.play(); // Delayed native playing event after a source/deck change.
    assert.equal(retired.paused, true);
    assert.equal(retired.muted, true);
    assert.equal(e.player.nativePlayingRevisionAtom.get(), revision);
    assert.equal(e.player.audioElement, active);
    assert.equal(active.paused, false);
    assert.equal(active.currentTime, 15);
    assert.equal(e.player.playingAtom.get(), true);
    assert.equal(e.queue.currentQueueMediaId, 2);
    e.player.pause();
    e.player.stopBrowserLifecycle();
});

test("foreground recovery silences an idle preload even without a fresh playing event", async () => {
    const e = setup();
    await start(e);
    const active = e.player.audioElement,
        idle = e.player._preloadAudio;
    assert.equal(idle.muted, true);
    idle.muted = false;
    idle.paused = false;
    for (const listener of e.documentListeners.get("visibilitychange"))
        listener();
    assert.equal(idle.paused, true);
    assert.equal(idle.muted, true);
    assert.equal(e.player.audioElement, active);
    assert.equal(active.paused, false);
    assert.equal(e.queue.currentQueueMediaId, 1);
    e.player.pause();
    e.player.stopBrowserLifecycle();
});

test("a late playing event from the inactive media kind cannot add a second audio output", async () => {
    const e = setup();
    await start(e);
    const audio = e.player.audioElement,
        video = e.player.videoElement;
    video.src = "https://test/retired-video";
    await video.play();
    assert.equal(video.paused, true);
    assert.equal(audio.paused, false);
    e.player.pause();
    e.queue.currentMedia = {
        type: "video",
        publicId: "video",
        downloaded: true,
        videoUrl: "https://test/video",
    };
    e.player._playRequested = true;
    await video.play();
    await audio.play();
    assert.equal(audio.paused, true);
    assert.equal(video.paused, false);
    e.player.pause();
    e.player.stopBrowserLifecycle();
});

test("playback observations distinguish native progress, programmatic seeks and slider previews", async () => {
    const e = setup();
    await start(e);
    const positions = [];
    const unsubscribe = e.player.playbackPositionAtom.listen((position) =>
        positions.push({ ...position })
    );
    try {
        e.player.audioElement.currentTime = 2;
        e.player.audioElement.ontimeupdate();
        assert.equal(positions.at(-1).kind, "progress");
        assert.equal(positions.at(-1).timeTo, 2);
        assert.equal(positions.at(-1).mediaPublicId, "a");
        e.player.setCurrentTime(20);
        assert.equal(positions.at(-1).kind, "seek");
        assert.equal(positions.at(-1).timeFrom, 2);
        assert.equal(positions.at(-1).timeTo, 20);
        assert.equal(positions.at(-1).seeking, false);
        e.player.beginSeek();
        assert.equal(positions.at(-1).seeking, true);
        e.player.setCurrentTime(30, false);
        assert.equal(positions.at(-1).kind, "seek");
        assert.equal(positions.at(-1).seeking, true);
        const duringDrag = positions.length;
        e.player.audioElement.ontimeupdate();
        assert.equal(positions.length, duringDrag);
        e.player.endSeek(40);
        assert.equal(positions.at(-1).kind, "seek");
        assert.equal(positions.at(-1).timeFrom, 20);
        assert.equal(positions.at(-1).timeTo, 40);
        assert.equal(positions.at(-1).seeking, false);
        e.player.audioElement.currentTime = 41;
        e.player.audioElement.ontimeupdate();
        assert.equal(positions.at(-1).kind, "progress");
        assert.equal(positions.at(-1).timeFrom, 40);
        assert.equal(positions.at(-1).timeTo, 41);
        e.player.audioElement.currentTime = NaN;
        const beforeInvalid = positions.length;
        e.player.audioElement.ontimeupdate();
        assert.equal(positions.length, beforeInvalid);
        e.queue.setQueueMediaId(2);
        await e.player.setMedia();
        assert.equal(positions.at(-1).mediaPublicId, "b");
        assert.equal(positions.at(-1).kind, "seek");
    } finally {
        unsubscribe();
        e.player.stopBrowserLifecycle();
    }
});

test("normal handoff promotes the buffered deck instead of reloading its URL", async () => {
    const e = setup();
    await e.player.setMedia();
    e.player.play();
    await flush();
    await e.player.preloadNextTrack();
    const incoming = e.player._preloadAudio;
    const previous = e.player.audioElement;
    const source = incoming.src;
    assert.equal(incoming.preload, "auto");
    e.queue.setQueueMediaId(2);
    await e.player.setMedia();
    assert.equal(e.player.audioElement, incoming);
    assert.equal(incoming.src, source);
    assert.equal(incoming.muted, false);
    assert.equal(e.player._preloadAudio, previous);
    assert.equal(previous.src, "");
    e.player.stopBrowserLifecycle();
});

test("background playback still prepares the next song when mixing is disabled", async () => {
    const e = setup();
    await start(e);
    e.player.configureTransitions({ enabled: false });
    e.document.hidden = true;
    e.player._preloadedUri = undefined;
    e.player._onPlayingStarted();
    await flush();
    assert.equal(e.player._preloadedUri, "https://test/b");
    assert.equal(e.player._preloadAudio.preload, "auto");
    e.player.stopBrowserLifecycle();
});

for (const [startTimeMs, endTimeMs, startTime] of [
    [10000, 20000, 10],
    [10000, null, 10],
    [null, 20000, 0],
    [null, null, 0],
]) {
    test(`queue bounds ${startTimeMs}/${endTimeMs} set the initial position and clamp seeks`, async () => {
        const e = setup();
        Object.assign(e.queue.queue[0], { startTimeMs, endTimeMs });
        await start(e);
        assert.equal(e.player.audioElement.currentTime, startTime);
        e.player.setCurrentTime(5, false);
        assert.equal(e.player.audioElement.currentTime, Math.max(startTime, 5));
        e.player.endSeek(45);
        assert.equal(
            e.player.audioElement.currentTime,
            endTimeMs == null ? 45 : 20
        );
        assert.equal(e.player.currentTime, endTimeMs == null ? 45 : 20);
        e.player.pause();
    });
}

test("adjacent sections of the same media advance by occurrence and start at their own bounds", async () => {
    const e = setup();
    const [first, second] = e.queue.queue;
    Object.assign(first, { startTimeMs: 10000, endTimeMs: 20000 });
    Object.assign(second, {
        media: first.media,
        startTimeMs: 20000,
        endTimeMs: 30000,
    });
    await start(e);
    const audio = e.player.audioElement;
    audio.currentTime = 19;
    audio.ontimeupdate();
    await flush();
    assert.equal(
        e.queue.currentQueueMediaId,
        1,
        "crossfade must preserve the section end"
    );
    audio.currentTime = 20.25;
    audio.ontimeupdate();
    audio.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 2);
    assert.equal(e.player.audioElement.currentTime, 20);
    assert.equal(e.player.playingAtom.get(), true);
    assert.equal(e.messages.filter((m) => m.kind === "ended").length, 1);
    e.player.audioElement.currentTime = 30;
    e.player.audioElement.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 3);
    assert.equal(e.player.audioElement.currentTime, 0);
    e.player.pause();
});

test("repeat one returns to the section start at its end", async () => {
    const e = setup();
    Object.assign(e.queue.queue[0], { startTimeMs: 10000, endTimeMs: 20000 });
    e.setRepeat("ONE");
    await start(e);
    const audio = e.player.audioElement;
    audio.currentTime = 20;
    audio.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 1);
    assert.equal(e.player.audioElement.currentTime, 10);
    assert.equal(e.player.playingAtom.get(), true);
    e.player.pause();
});

test("a start-only section plays through to native media end", async () => {
    const e = setup();
    Object.assign(e.queue.queue[0], { startTimeMs: 10000, endTimeMs: null });
    await start(e);
    const audio = e.player.audioElement;
    audio.currentTime = 59;
    audio.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 1);
    audio.onended();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 2);
    e.player.pause();
});

test("remote section playback resumes inside its bounds and never advances a passive client", async () => {
    const e = setup();
    Object.assign(e.queue.queue[0], { startTimeMs: 10000, endTimeMs: 20000 });
    await e.player.setMedia(false, "remote-playback", 15000, false);
    assert.equal(e.player.audioElement.currentTime, 15);
    e.player.audioElement.currentTime = 25;
    e.player.audioElement.ontimeupdate();
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 1);
    assert.equal(e.messages.filter((m) => m.kind === "ended").length, 0);
    e.player.pause();
});

// Loudness normalization: -14 LUFS target, -1 dBTP boost ceiling, 4 dB headroom.
const factorDb = (db) => 10 ** (db / 20);
const close = (actual, expected) =>
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `expected ${expected}, got ${actual}`
    );
const deckGain = (env, element) =>
    env.player._mixer._decks.get(element).normalization.gain.value;

test("native playback scales each song's volume by its measured loudness", async () => {
    const e = setup();
    e.queue.queue[0].media.loudness = { integratedLufs: -8, truePeakDbtp: 0.5 };
    e.queue.queue[1].media.loudness = {
        integratedLufs: -20,
        truePeakDbtp: -3,
    };
    await e.player.setMedia();
    e.player.volume = 0.5;
    const el = e.player.audioElement;
    // A loud master is turned down 6 dB, plus the shared headroom.
    close(el.volume, 0.5 * factorDb(-6 - 4));
    assert.equal(e.player.volume, 0.5);

    // A quiet concert may only rise until its peak reaches -1 dBTP (+2 dB).
    e.queue.setQueueMediaId(2);
    await e.player.setMedia();
    close(e.player.audioElement.volume, 0.5 * factorDb(2 - 4));

    // Unmeasured media plays as if already at the target.
    e.queue.setQueueMediaId(3);
    await e.player.setMedia();
    close(e.player.audioElement.volume, 0.5 * factorDb(-4));
    e.player.pause();
});

test("videos are normalized by their own measured loudness", async () => {
    const e = setup();
    e.queue.currentMedia = {
        type: "video",
        publicId: "video",
        downloaded: true,
        videoUrl: "https://test/video",
        duration_ms: 60000,
        loudness: { integratedLufs: -10, truePeakDbtp: -0.5 },
    };
    e.queue.currentQueueMediaId = 7;
    await e.player.setMedia();
    e.player.volume = 0.5;
    close(e.player.videoElement.volume, 0.5 * factorDb(-4 - 4));
    assert.equal(e.player.volume, 0.5);

    // A video not measured yet plays as if already at the target.
    e.queue.currentMedia = { ...e.queue.currentMedia, loudness: null };
    e.player.volume = 0.5;
    close(e.player.videoElement.volume, 0.5 * factorDb(-4));
    e.player.pause();
});

test("turning normalization off or on applies immediately", async () => {
    const e = setup();
    e.queue.queue[0].media.loudness = { integratedLufs: -8, truePeakDbtp: 0 };
    await e.player.setMedia();
    e.player.volume = 0.8;
    close(e.player.audioElement.volume, 0.8 * factorDb(-10));

    e.setSession({ normalizeLoudness: false });
    close(e.player.audioElement.volume, 0.8);
    e.setSession({ normalizeLoudness: true });
    close(e.player.audioElement.volume, 0.8 * factorDb(-10));
    // A session cached before the setting existed keeps normalization on.
    e.setSession({});
    close(e.player.audioElement.volume, 0.8 * factorDb(-10));
    e.player.pause();
});

test("crossfade decks keep their own track's normalization", async () => {
    const e = setup();
    e.queue.queue[0].media.loudness = { integratedLufs: -8, truePeakDbtp: 0 };
    e.queue.queue[1].media.loudness = {
        integratedLufs: -18,
        truePeakDbtp: -6,
    };
    await start(e);
    e.player.volume = 0.5;
    const first = e.player.audioElement;
    // Routed decks play at full element volume; gain lives in the graph.
    assert.equal(first.volume, 1);
    close(deckGain(e, first), factorDb(-10));

    await e.player.preloadNextTrack();
    const next = e.player._preloadAudio;
    close(deckGain(e, next), factorDb(4 - 4));

    e.setSession({ normalizeLoudness: false });
    assert.equal(deckGain(e, first), 1);
    assert.equal(deckGain(e, next), 1);
    e.player.pause();
});

test("the normalization listener is released with synchronization", () => {
    const e = setup();
    assert.equal(e.sessionListenerCount(), 1);
    e.player.stopSynchronization();
    assert.equal(e.sessionListenerCount(), 0);
    e.player.init();
    assert.equal(e.sessionListenerCount(), 1);
});
