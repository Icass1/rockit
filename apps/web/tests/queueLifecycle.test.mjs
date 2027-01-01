/* eslint @typescript-eslint/explicit-function-return-type: "off" */
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
    stdin: {
        contents: `export {BaseQueueManager} from '../../packages/shared/src/managers/baseQueueManager';
export {BaseUserManager} from '../../packages/shared/src/managers/baseUserManager';
export {LibraryPlaybackManager} from '../../packages/shared/src/managers/libraryPlaybackManager';
export {CollectionPager} from '../../packages/shared/src/managers/collectionPager';
export {CollectionTree} from '../../packages/shared/src/managers/collectionTree';
export {QueueManager as WebQueueManager} from './lib/managers/queueManager';
export {setRockIt} from '../../packages/shared/src/rockit/rockitRef';
export {createAtom} from '../../packages/shared/src/lib/store';`,
        resolveDir: new URL("../", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "fixture",
    platform: "node",
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
    plugins: [
        {
            name: "runtime-isolation",
            setup(builder) {
                builder.onResolve(
                    { filter: /^@\/lib\/rockit\/rockIt$/ },
                    () => ({ path: "runtime", namespace: "fixture" })
                );
                builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
                    contents:
                        "export const rockIt=new Proxy({}, {get:(_,key)=>globalThis.runtime[key]});",
                }));
            },
        },
    ],
});
const flush = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
};
const ok = (result) => ({ isOk: () => true, isNotOk: () => false, result });
const fail = () => ({
    isOk: () => false,
    isNotOk: () => true,
    message: "failed",
});
function deferred() {
    let resolve;
    const promise = new Promise((yes) => {
        resolve = yes;
    });
    return { promise, resolve };
}
async function acceptInsert(e, medias) {
    await flush();
    const request = e.take("insertQueueItems");
    const inserted = page({
        ids: [0, ...medias.map((_, index) => index + 2), 1],
    });
    inserted.queue.forEach((item, index) => {
        item.sortedIndex = index;
        item.randomIndex = index;
    });
    medias.forEach((media, index) => {
        inserted.queue[index + 1].media = media;
    });
    request.resolve(
        ok({
            queueMediaIds: medias.map((_, index) => index + 2),
            offset: 0,
            total: inserted.total,
        })
    );
    await flush();
    e.take("getQueue").resolve(ok(inserted));
    await flush();
}
const song = (publicId) => ({
    type: "song",
    publicId,
    name: publicId,
    artists: [],
    downloaded: true,
});
function page({
    offset = 0,
    ids = [0, 1],
    total = ids.length,
    current = ids[0],
    prefix = "song",
} = {}) {
    return {
        offset,
        total,
        queueType: "SORTED",
        currentQueueMediaId: current,
        queue: ids.map((id) => ({
            queueMediaId: id,
            sortedIndex: id,
            randomIndex: id,
            listPublicId: "list",
            media: song(prefix + id),
        })),
    };
}
function setup({ seed = page(), playing = false, web = false } = {}) {
    const timers = new Map(),
        handlers = new Map(),
        requests = [],
        errors = [];
    let serial = 0;
    const context = vm.createContext({
        process: { env: {} },
        setTimeout(fn, delay) {
            const id = ++serial;
            timers.set(id, { fn, delay });
            return id;
        },
        clearTimeout(id) {
            timers.delete(id);
        },
    });
    vm.runInContext(outputFiles[0].text, context);
    const { BaseQueueManager, setRockIt, createAtom } = context.fixture;
    const queue = new (
        web ? context.fixture.WebQueueManager : BaseQueueManager
    )();
    const calls = { loads: 0, plays: 0, pauses: 0, playback: 0, snapshots: 0 };
    const socket = {
        onMessage(type, fn) {
            if (!handlers.has(type)) handlers.set(type, new Set());
            handlers.get(type).add(fn);
        },
        offMessage(type, fn) {
            handlers.get(type)?.delete(fn);
        },
        requestPlaybackState() {
            calls.playback++;
        },
        sendCurrentQueue(data) {
            calls.snapshots++;
            calls.queueMessage = data;
        },
        sendSkipClicked() {},
        sendMediaClicked() {},
    };
    const runtime = {
        queueManager: queue,
        webSocketManager: socket,
        userManager: {
            loggedInAtom: createAtom(true),
            repeatModeAtom: createAtom("OFF"),
            queueTypeAtom: createAtom("SORTED"),
            queueType: "SORTED",
        },
        mediaPlayerManager: {
            playingAtom: createAtom(playing),
            isPlaybackOwner: true,
            currentTime: 0,
            setCurrentTime(time) {
                this.currentTime = time;
            },
            async setMedia() {
                calls.loads++;
            },
            play() {
                calls.plays++;
            },
            pause() {
                calls.pauses++;
            },
        },
        bookmarkManager: {
            skipToNextBookmark: () => false,
            skipToPrevBookmark: () => false,
        },
        notificationManager: {
            notifyError: (message) => errors.push(message),
            notifyInfo: (message) => errors.push(message),
        },
        vocabularyManager: {
            vocabulary: {
                ERROR_GETTING_QUEUE: "queue failure",
                DOWNLOAD_STARTED: "download started",
                ERROR_STARTING_DOWNLOAD: "could not start",
            },
        },
        http: new Proxy(
            {},
            {
                get:
                    (_, name) =>
                    (...args) => {
                        const pending = deferred();
                        requests.push({ name, args, ...pending });
                        return pending.promise;
                    },
            }
        ),
    };
    context.runtime = runtime;
    setRockIt(runtime);
    if (seed) queue.seedQueue(seed);
    const take = (name) => {
        const index = requests.findIndex((r) => r.name === name);
        assert.ok(index >= 0, `Missing request ${name}`);
        return requests.splice(index, 1)[0];
    };
    return {
        queue,
        runtime,
        calls,
        timers,
        handlers,
        requests,
        errors,
        take,
        context,
    };
}

test("Play Library mixes direct and collection tracks in either queue mode", async () => {
    for (const mode of ["SORTED", "RANDOM"]) {
        const e = setup();
        const { LibraryPlaybackManager } = e.context.fixture;
        const manager = new LibraryPlaybackManager();
        e.runtime.userManager.queueTypeAtom.set(mode);
        const samples = [0.99, 0.3, 0.85, 0, 0, 0.99, 0.3, 0.99];
        e.context.Math = Object.create(Math, {
            random: {
                value: () => {
                    assert.ok(
                        samples.length,
                        "each library selection is shuffled once"
                    );
                    return samples.shift();
                },
            },
        });
        const tracks = () =>
            Array.from(e.queue.queue, ({ media }) => media.publicId);
        const queuePage = (medias) => ({
            queue: medias.map((media) => ({ media })),
        });
        async function start() {
            const play = manager.playAsync();
            assert.equal(manager.loadingAtom.get(), true);
            e.take("getUserLibraryMedias").resolve(
                ok({
                    songs: [song("direct-1"), song("direct-2")].map((item) => ({
                        item,
                    })),
                    videos: [],
                    albums: [{ item: { publicId: "album" } }],
                    playlists: [{ item: { publicId: "playlist" } }],
                })
            );
            await flush();
            const album = e.take("resolveCollectionQueue");
            const playlist = e.take("resolveCollectionQueue");
            assert.deepEqual(album.args, ["album"]);
            assert.deepEqual(playlist.args, ["playlist"]);
            playlist.resolve(
                ok(queuePage([song("album-2"), song("playlist-1")]))
            );
            return { play, album };
        }
        const albumTracks = [
            song("album-1"),
            song("direct-1"),
            { ...song("unavailable"), downloaded: false },
            song("album-2"),
        ];
        const first = await start();
        await flush();
        assert.equal(e.calls.plays, 0);
        first.album.resolve(ok(queuePage(albumTracks)));
        await first.play;
        assert.deepEqual(tracks(), [
            "album-2",
            "direct-1",
            "album-1",
            "direct-2",
            "playlist-1",
        ]);
        assert.equal(e.queue.currentMedia.publicId, tracks()[0]);
        assert.equal(e.queue.currentList, "library");
        assert.equal(manager.loadingAtom.get(), false);
        assert.ok(
            e.calls.queueMessage.queue.every(
                ({ sortedIndex, randomIndex }) => sortedIndex === randomIndex
            )
        );
        e.queue.skipForward();
        assert.equal(e.queue.currentMedia.publicId, "direct-1");

        const second = await start();
        second.album.resolve(ok(queuePage(albumTracks)));
        await second.play;
        assert.deepEqual(tracks(), [
            "album-1",
            "direct-2",
            "playlist-1",
            "album-2",
            "direct-1",
        ]);
        assert.equal(e.queue.currentMedia.publicId, tracks()[0]);
    }
});

test("a pending library selection yields to a newer track selection", async () => {
    const e = setup();
    const manager = new e.context.fixture.LibraryPlaybackManager();
    const pending = manager.playAsync();
    const library = e.take("getUserLibraryMedias");
    e.queue.setQueueMediaId(1);
    library.resolve(
        ok({
            songs: [{ item: song("library") }],
            videos: [],
            albums: [],
            playlists: [],
        })
    );
    await pending;
    assert.equal(e.queue.currentMedia.publicId, "song1");
    assert.equal(e.calls.plays, 0);
    assert.equal(manager.loadingAtom.get(), false);
});

test("native-compatible initialization is idempotent, balanced and preserves the seeded queue on restart", async () => {
    const e = setup();
    const first = e.queue.init();
    assert.equal(e.queue.init(), first);
    await first;
    assert.equal(e.requests.length, 0);
    assert.equal(e.calls.loads, 1);
    assert.equal(e.queue.sortedQueueAtom.length, 2);
    for (const name of ["current_queue", "current_media"])
        assert.equal(e.handlers.get(name).size, 1);
    assert.equal(e.queue.currentMediaAtom.lc, 1);
    assert.equal(e.runtime.mediaPlayerManager.playingAtom.lc, 1);
    assert.equal(e.runtime.userManager.repeatModeAtom.lc, 1);
    const identity = e.queue.queueIdentity;
    const oldMedia = [...e.handlers.get("current_media")][0];
    e.queue.stop();
    e.queue.stop();
    for (const name of ["current_queue", "current_media"])
        assert.equal(e.handlers.get(name).size, 0);
    assert.equal(e.queue.currentMediaAtom.lc, 0);
    assert.equal(e.runtime.mediaPlayerManager.playingAtom.lc, 0);
    assert.equal(e.runtime.userManager.repeatModeAtom.lc, 0);
    await e.queue.init();
    oldMedia({ queueMediaId: 1, mediaPublicId: "song1" });
    assert.equal(e.queue.currentQueueMediaId, 0);
    assert.equal(e.queue.queueIdentity, identity);
    assert.equal(e.calls.loads, 1);
    assert.equal(e.calls.plays + e.calls.pauses, 0);
    e.queue.stop();
});

test("stopped initialization cannot apply a late response or reattach integrations after a restart", async () => {
    for (const result of [ok(page({ prefix: "old" })), fail()]) {
        const e = setup({ seed: null });
        const first = e.queue.init(),
            old = e.take("getQueue");
        e.queue.stop();
        const second = e.queue.init(),
            fresh = e.take("getQueue");
        fresh.resolve(ok(page({ prefix: "new" })));
        await second;
        old.resolve(result);
        await first;
        assert.equal(e.queue.currentMedia.publicId, "new0");
        assert.equal(e.calls.loads, 1);
        assert.equal(e.calls.playback, 1);
        assert.equal(e.handlers.get("current_queue").size, 1);
        assert.equal(e.errors.length, 0);
        e.queue.stop();
    }
});

test("latest refresh wins and a pending refresh cannot replace a user-selected queue", async () => {
    const e = setup();
    await e.queue.init();
    const first = e.queue.refreshAsync(),
        old = e.take("getQueue");
    const second = e.queue.refreshAsync(),
        fresh = e.take("getQueue");
    fresh.resolve(ok(page({ prefix: "new" })));
    await second;
    old.resolve(ok(page({ prefix: "old" })));
    await first;
    assert.equal(e.queue.currentMedia.publicId, "new0");
    const pending = e.queue.refreshAsync(),
        read = e.take("getQueue");
    e.queue.setMedia([song("chosen")], "chosen-list");
    read.resolve(ok(page({ prefix: "late" })));
    await pending;
    assert.equal(e.queue.queue[0].media.publicId, "chosen");
    assert.equal(e.calls.playback, 2);
    e.queue.stop();
});

test("page requests deduplicate and stale cleanup cannot remove the replacement load at the same offset", async () => {
    for (const oldResult of [
        ok(page({ offset: 2, ids: [2, 3], total: 4 })),
        fail(),
    ]) {
        const e = setup({ seed: page({ total: 4 }) });
        await e.queue.init();
        const first = e.queue.loadNextQueuePageAsync(),
            old = e.take("getQueue");
        const duplicate = e.queue.loadNextQueuePageAsync();
        assert.equal(e.requests.length, 0);
        e.queue.stop();
        await e.queue.init();
        const second = e.queue.loadNextQueuePageAsync(),
            fresh = e.take("getQueue");
        old.resolve(oldResult);
        assert.equal(await first, false);
        assert.equal(await duplicate, false);
        const another = e.queue.loadNextQueuePageAsync();
        assert.equal(e.requests.length, 0);
        fresh.resolve(ok(page({ offset: 2, ids: [2, 3], total: 4 })));
        assert.equal(await second, true);
        assert.equal(await another, true);
        assert.equal(e.queue.queue.length, 4);
        assert.equal(e.errors.length, 0);
        e.queue.stop();
    }
});

test("paged next/previous preserve progression and reject a changed selection or stopped lifecycle", async () => {
    for (const backwards of [false, true]) {
        for (const interrupt of ["none", "selection", "stop"]) {
            const e = setup({
                seed: page({
                    offset: backwards ? 2 : 0,
                    ids: backwards ? [2, 3] : [0, 1],
                    total: 4,
                    current: backwards ? 2 : 1,
                }),
            });
            await e.queue.init();
            if (backwards) e.queue.skipBack();
            else e.queue.skipForward();
            const read = e.take("getQueue");
            if (interrupt === "selection")
                e.queue.setQueueMediaId(backwards ? 3 : 0);
            if (interrupt === "stop") e.queue.stop();
            read.resolve(
                ok(
                    page({
                        offset: backwards ? 0 : 2,
                        ids: backwards ? [0, 1] : [2, 3],
                        total: 4,
                    })
                )
            );
            await flush();
            assert.equal(e.calls.plays, interrupt === "none" ? 1 : 0);
            if (interrupt === "none")
                assert.equal(e.queue.currentQueueMediaId, backwards ? 1 : 2);
            e.queue.stop();
        }
    }
});

test("stop cancels autoplay timers and already-queued callbacks cannot prepare after restart", async () => {
    const e = setup({ playing: true });
    await e.queue.init();
    const oldTimer = [...e.timers.values()].find((t) => t.delay === 700);
    assert.ok(oldTimer);
    e.queue.stop();
    assert.equal(e.timers.size, 0);
    await e.queue.init();
    oldTimer.fn();
    assert.equal(e.requests.length, 0);
    assert.equal(e.timers.size, 1);
    e.queue.stop();
});

test("late local/external recommendation responses do not alter a restarted queue", async () => {
    for (const external of [false, true]) {
        const e = setup();
        await e.queue.init();
        const first = e.queue.loadAutoplaySuggestionsAsync(),
            old = e.take("getRelatedSongs");
        assert.equal(old.args[2], true);
        e.queue.stop();
        await e.queue.init();
        const second = e.queue.loadAutoplaySuggestionsAsync(),
            fresh = e.take("getRelatedSongs");
        old.resolve(
            ok(
                external
                    ? { songs: [], discover: [{ publicId: "stale" }] }
                    : { songs: [song("stale")], discover: [] }
            )
        );
        await first;
        await flush();
        assert.equal(e.queue.autoplay.length, 0);
        assert.equal(e.queue.autoplayLoadingAtom.get(), true);
        fresh.resolve(ok({ songs: [song("fresh")], discover: [] }));
        await second;
        assert.equal(e.queue.autoplay[0].publicId, "fresh");
        e.queue.stop();
    }
});

test("old preparation finally cannot unlock a new preparation or resurrect retry timers", async () => {
    const e = setup({ playing: true });
    await e.queue.init();
    const first = e.queue.prepareAutoplayAsync();
    e.take("getRelatedSongs").resolve(
        ok({ songs: [song("old")], discover: [] })
    );
    await flush();
    const old = e.take("prepareRecommendations");
    assert.equal(
        e.requests.filter((request) => request.name === "getRelatedSongs")
            .length,
        0
    );
    e.queue.stop();
    await e.queue.init();
    const second = e.queue.prepareAutoplayAsync();
    e.take("getRelatedSongs").resolve(
        ok({ songs: [song("fresh")], discover: [] })
    );
    await flush();
    const fresh = e.take("prepareRecommendations");
    old.resolve(ok({ songs: [], discover: [] }));
    await first;
    await e.queue.prepareAutoplayAsync();
    assert.equal(
        e.requests.filter((r) => r.name === "prepareRecommendations").length,
        0
    );
    assert.equal(
        [...e.timers.values()].filter((t) => t.delay === 15000).length,
        0
    );
    fresh.resolve(ok({ songs: [], discover: [] }));
    await second;
    assert.equal(
        [...e.timers.values()].filter((t) => t.delay === 15000).length,
        1
    );
    e.queue.stop();
    assert.equal(e.timers.size, 0);
});

test("account reset clears queue/current media/recommendations and reloads the new account", async () => {
    const e = setup();
    await e.queue.init();
    const load = e.queue.loadAutoplaySuggestionsAsync();
    e.take("getRelatedSongs").resolve(
        ok({ songs: [song("private")], discover: [] })
    );
    await load;
    e.queue.reset();
    assert.equal(e.queue.queue.length, 0);
    assert.equal(e.queue.sortedQueueAtom.length, 0);
    assert.equal(e.queue.currentMedia, undefined);
    assert.equal(e.queue.currentList, undefined);
    assert.equal(e.queue.currentQueueMediaId, null);
    assert.equal(e.queue.queueTotalCount, 0);
    assert.equal(e.queue.autoplay.length, 0);
    const restart = e.queue.init();
    e.take("getQueue").resolve(ok(page({ prefix: "new-account" })));
    await restart;
    assert.equal(e.queue.currentMedia.publicId, "new-account0");
    e.queue.stop();
});

test("wrapping across unloaded pages keeps queue boundaries and stops after a selection change", async () => {
    for (const backwards of [false, true]) {
        for (const interrupted of [false, true]) {
            const e = setup({
                seed: page({
                    offset: backwards ? 0 : 2,
                    ids: backwards ? [0, 1] : [2, 3],
                    total: 4,
                    current: backwards ? 0 : 3,
                }),
            });
            await e.queue.init();
            if (backwards) e.queue.skipBack();
            else e.queue.skipForward();
            const read = e.take("getQueue");
            if (interrupted) e.queue.setQueueMediaId(backwards ? 1 : 2);
            read.resolve(
                ok(
                    page({
                        offset: backwards ? 2 : 0,
                        ids: backwards ? [2, 3] : [0, 1],
                        total: 4,
                    })
                )
            );
            await flush();
            assert.equal(e.calls.plays, interrupted ? 0 : 1);
            if (!interrupted)
                assert.equal(e.queue.currentQueueMediaId, backwards ? 3 : 0);
            else
                assert.ok(
                    e.queue.queue.some(
                        (item) =>
                            item.queueMediaId === e.queue.currentQueueMediaId
                    )
                );
            e.queue.stop();
        }
    }
});

test("cleanup detaches handlers from the socket used for setup", async () => {
    const e = setup();
    await e.queue.init();
    e.runtime.webSocketManager = {
        offMessage() {
            throw new Error("Wrong socket");
        },
    };
    e.queue.stop();
    assert.equal(e.handlers.get("current_queue").size, 0);
    assert.equal(e.handlers.get("current_media").size, 0);
});

test("collection playback keeps the returned total, offset and selected occurrence", async () => {
    for (const id of ["collection", "liked", "latest-downloads"]) {
        const e = setup({ web: true });
        await e.queue.init();
        const selected = e.queue.playCollection(id, "chosen51");
        const read = e.take(
            id === "collection"
                ? "createCollectionQueue"
                : "createFeaturedQueue"
        );
        assert.equal(read.args[1].startPublicId, "chosen51");
        read.resolve(
            ok(
                page({
                    offset: 50,
                    ids: [50, 51],
                    total: 200,
                    current: 51,
                    prefix: "chosen",
                })
            )
        );
        await selected;
        assert.equal(e.queue.currentMedia.publicId, "chosen51");
        assert.equal(e.queue.queueTotalCount, 200);
        assert.equal(e.queue.hasPreviousQueuePage, true);
        assert.equal(e.queue.hasNextQueuePage, true);
        assert.equal(e.queue.readyAtom.get(), true);
        assert.equal(e.calls.plays, 1);
        e.queue.stop();
    }
});

test("late collection responses cannot supersede another selection or cross an account lifecycle", async () => {
    for (const interrupt of ["selection", "restart", "reset"]) {
        for (const result of [
            ok(page({ prefix: "stale" })),
            { ...fail(), code: 0 },
        ]) {
            const e = setup();
            await e.queue.init();
            let cached = 0;
            e.queue.cacheCollectionQueueAsync = async () => cached++;
            const pending = e.queue.playCollection("collection"),
                read = e.take("createCollectionQueue");
            if (interrupt === "selection") e.queue.setQueueMediaId(1);
            if (interrupt === "restart") {
                e.queue.stop();
                await e.queue.init();
            }
            if (interrupt === "reset") e.queue.reset();
            const identity = e.queue.queueIdentity;
            read.resolve(result);
            await pending;
            assert.equal(e.queue.queueIdentity, identity);
            assert.equal(e.calls.plays, 0);
            assert.equal(cached, 0);
            assert.equal(e.requests.length, 0);
            assert.equal(e.errors.length, 0);
            e.queue.stop();
        }
    }
});

test("the latest explicit collection/recommendation selection wins", async () => {
    const e = setup();
    await e.queue.init();
    const first = e.queue.playCollection("collection"),
        old = e.take("createCollectionQueue");
    const second = e.queue.playRecommendedMediaAsync(song("chosen")),
        fresh = e.take("getSong");
    fresh.resolve(ok(song("chosen")));
    await second;
    old.resolve(ok(page({ prefix: "stale" })));
    await first;
    assert.equal(e.queue.currentMedia.publicId, "chosen");
    assert.equal(e.calls.plays, 1);
    e.queue.stop();
});

test("offline collection resolution retains playback and rejects a late fallback after restart", async () => {
    for (const interrupted of [false, true]) {
        const e = setup();
        await e.queue.init();
        const pending = e.queue.playCollection("collection", "cached1");
        e.take("createCollectionQueue").resolve({ ...fail(), code: 0 });
        await flush();
        const cached = e.take("resolveCollectionQueue");
        if (interrupted) {
            e.queue.stop();
            await e.queue.init();
        }
        cached.resolve(ok(page({ prefix: "cached" })));
        await pending;
        assert.equal(
            e.queue.currentMedia.publicId,
            interrupted ? "song0" : "cached1"
        );
        assert.equal(e.calls.plays, interrupted ? 0 : 1);
        assert.equal(e.errors.length, 0);
        e.queue.stop();
    }
});

for (const method of [
    "addListToQueueTopAsync",
    "addListToQueueRandomAsync",
    "addListToQueueBottomAsync",
])
    test(`${method} retains valid inserts and discards obsolete list resolution`, async () => {
        for (const interrupt of ["none", "replacement", "restart"]) {
            const e = setup();
            await e.queue.init();
            const pending = e.queue[method]({
                type: "album",
                publicId: "album",
            });
            const read = e.take("resolveCollectionQueue");
            if (interrupt === "replacement")
                e.queue.setMedia([song("replacement")], "other");
            if (interrupt === "restart") {
                e.queue.stop();
                await e.queue.init();
            }
            read.resolve(ok(page({ prefix: "insert" })));
            if (interrupt === "none")
                await acceptInsert(e, [song("insert0"), song("insert1")]);
            await pending;
            assert.equal(
                e.queue.queue.some((item) => item.media.publicId === "insert0"),
                interrupt === "none"
            );
            e.queue.stop();
        }
    });

test("recommendation selection cannot start a download or play from a stale song response", async () => {
    for (const autoplay of [false, true]) {
        for (const result of [
            ok(song("old")),
            ok({ ...song("old"), downloaded: false }),
            fail(),
        ]) {
            const e = setup();
            await e.queue.init();
            const pending = autoplay
                ? e.queue.playAutoplayRecommendationAsync({
                      kind: "song",
                      song: song("old"),
                  })
                : e.queue.playRecommendedMediaAsync(song("old"));
            const read = e.take("getSong");
            e.queue.stop();
            await e.queue.init();
            read.resolve(result);
            await pending;
            assert.equal(e.requests.length, 0);
            assert.equal(e.errors.length, 0);
            assert.equal(e.calls.plays, 0);
            assert.equal(e.queue.queue.length, 2);
            e.queue.stop();
        }
    }
});

test("a missing song plays as soon as its download can be heard", async () => {
    const e = setup();
    await e.queue.init();
    const pending = e.queue.playRecommendedMediaAsync(song("missing"), [
        song("before"),
        song("missing"),
        { ...song("other"), downloaded: false },
    ]);
    e.take("getSong").resolve(ok({ ...song("missing"), downloaded: false }));
    await flush();
    e.take("startStream").resolve(ok({ downloadPublicId: "download" }));
    await flush();
    assert.equal(e.queue.pendingSelectionAtom.get().publicId, "missing");
    e.take("waitForStream").resolve(ok({ status: "preparing" }));
    await flush();
    assert.equal(e.calls.plays, 0);
    e.take("waitForStream").resolve(ok({ status: "live" }));
    await pending;
    assert.equal(e.calls.plays, 1);
    assert.equal(e.queue.currentMedia.publicId, "missing");
    assert.match(
        e.queue.currentMedia.audioUrl,
        /\/downloader\/stream\/download\/audio$/
    );
    assert.equal(e.queue.queue.length, 2);
    assert.deepEqual(e.errors, ["download started"]);
    e.queue.stop();
});

test("a failed or abandoned live download leaves the queue alone", async () => {
    for (const interrupted of [false, true]) {
        const e = setup();
        await e.queue.init();
        const pending = e.queue.playRecommendedMediaAsync(song("missing"));
        e.take("getSong").resolve(
            ok({ ...song("missing"), downloaded: false })
        );
        await flush();
        e.take("startStream").resolve(ok({ downloadPublicId: "download" }));
        await flush();
        const wait = e.take("waitForStream");
        if (interrupted) e.queue.setQueueMediaId(1);
        wait.resolve(ok({ status: interrupted ? "live" : "failed" }));
        await pending;
        assert.equal(e.calls.plays, 0);
        assert.deepEqual(
            e.errors,
            interrupted
                ? ["download started"]
                : ["download started", "could not start"]
        );
        assert.notEqual(e.queue.currentMedia.publicId, "missing");
        e.queue.stop();
    }
});

test("stale download acknowledgements cannot show success or error in another lifecycle", async () => {
    for (const kind of ["recommendation", "autoplay", "discover"]) {
        for (const result of [ok({}), fail()]) {
            const e = setup();
            await e.queue.init();
            const pending =
                kind === "recommendation"
                    ? e.queue.playRecommendedMediaAsync(song("missing"))
                    : e.queue.playAutoplayRecommendationAsync(
                          kind === "autoplay"
                              ? { kind: "song", song: song("missing") }
                              : {
                                    kind: "discover",
                                    item: { name: "missing", artists: [] },
                                }
                      );
            if (kind !== "discover") {
                e.take("getSong").resolve(
                    ok({ ...song("missing"), downloaded: false })
                );
                await flush();
            }
            const read = e.take(
                {
                    recommendation: "startStream",
                    autoplay: "startDownload",
                    discover: "startDownloadFromSearch",
                }[kind]
            );
            e.queue.stop();
            await e.queue.init();
            read.resolve(result);
            await pending;
            assert.equal(e.errors.length, 0);
            e.queue.stop();
        }
    }
});

test("offline collection cache opening cannot write after queue cleanup", async () => {
    for (const interrupted of [false, true]) {
        const e = setup({ web: true });
        await e.queue.init();
        const opened = deferred(),
            writes = [];
        e.context.Response = Response;
        e.context.window = { caches: {} };
        e.context.caches = { open: () => opened.promise };
        const pending = e.queue.cacheCollectionQueueAsync("collection", page());
        if (interrupted) {
            e.queue.stop();
            await e.queue.init();
        }
        opened.resolve({ put: async (...args) => writes.push(args) });
        await pending;
        assert.equal(writes.length, interrupted ? 0 : 1);
        if (!interrupted) {
            assert.match(
                writes[0][0],
                /media\/collection\/collection\/playable$/
            );
            assert.equal((await writes[0][1].json()).queue.length, 2);
        }
        e.queue.stop();
    }
});

test("current recommendation actions still insert playable songs and report download outcomes", async () => {
    for (const kind of ["song", "missing", "discover"]) {
        const e = setup();
        await e.queue.init();
        const pending = e.queue.playAutoplayRecommendationAsync(
            kind === "discover"
                ? { kind: "discover", item: { name: "new", artists: [] } }
                : { kind: "song", song: song("new") }
        );
        if (kind !== "discover") {
            e.take("getSong").resolve(
                ok({ ...song("new"), downloaded: kind === "song" })
            );
            await flush();
        }
        if (kind === "song") await acceptInsert(e, [song("new")]);
        if (kind !== "song")
            e.take(
                kind === "discover"
                    ? "startDownloadFromSearch"
                    : "startDownload"
            ).resolve(ok({}));
        await pending;
        if (kind === "song")
            assert.equal(e.queue.queue[1].media.publicId, "new");
        else assert.equal(e.errors[0], "download started");
        e.queue.stop();
    }
});

test("section playback replaces smaller or paged queues before selecting the clicked song", async () => {
    for (const mode of ["SORTED", "RANDOM"]) {
        for (const seed of [
            page({ ids: [0], total: 1 }),
            page({ ids: [0, 1], total: 100 }),
        ]) {
            const e = setup({ seed });
            await e.queue.init();
            e.runtime.userManager.queueTypeAtom.set(mode);
            const songs = Array.from({ length: 6 }, (_, index) =>
                song("section" + index)
            );
            e.queue.setMedia(songs, "home");
            e.queue.moveToMedia("section4");
            assert.equal(e.queue.currentMedia.publicId, "section4");
            assert.equal(e.queue.queue.length, songs.length);
            assert.deepEqual(
                Array.from(
                    e.queue.queue,
                    (entry) => entry.media.publicId
                ).sort(),
                songs.map((entry) => entry.publicId).sort()
            );
            assert.equal(e.errors.length, 0);
            assert.equal(e.requests.length, 0);
            e.queue.stop();
        }
    }
});

test("redownload refresh patches every mixed-queue occurrence without replaying or changing selection", async () => {
    const seed = page({ ids: [1, 2, 3], current: 2 });
    seed.queue[0].media = { ...song("shared"), provider: "First" };
    seed.queue[1].media = { ...song("shared"), provider: "First" };
    seed.queue[2].media = { ...song("other"), provider: "Other" };
    const e = setup({ seed });
    await e.queue.init();
    const loads = e.calls.loads;
    const refresh = e.queue.refreshDownloadedMediaAsync("shared");
    e.take("getMediaAsync").resolve(
        ok({
            media: {
                ...song("shared"),
                provider: "Refreshed",
                audioUrl: "new",
            },
        })
    );
    assert.equal(await refresh, true);
    assert.deepEqual(
        Array.from(e.queue.queueAtom.get(), (item) => item.queueMediaId),
        [1, 2, 3]
    );
    assert.deepEqual(
        Array.from(e.queue.queueAtom.get(), (item) => item.media.provider),
        ["Refreshed", "Refreshed", "Other"]
    );
    assert.equal(e.queue.currentQueueMediaId, 2);
    assert.equal(e.queue.currentMedia.provider, "Refreshed");
    assert.equal(e.calls.loads, loads);
    e.queue.stop();
});

test("a stopped lifecycle cannot install late redownload metadata", async () => {
    const e = setup();
    await e.queue.init();
    const refresh = e.queue.refreshDownloadedMediaAsync("song0");
    const pending = e.take("getMediaAsync");
    e.queue.stop();
    pending.resolve(ok({ media: { ...song("song0"), provider: "Obsolete" } }));
    assert.equal(await refresh, false);
    assert.notEqual(e.queue.currentMedia.provider, "Obsolete");
});

test("concurrent redownload refresh keeps the newest metadata and rejects unrelated identities", async () => {
    const e = setup();
    await e.queue.init();
    const first = e.queue.refreshDownloadedMediaAsync("song0");
    const old = e.take("getMediaAsync");
    const second = e.queue.refreshDownloadedMediaAsync("song0");
    const fresh = e.take("getMediaAsync");
    fresh.resolve(ok({ media: { ...song("song0"), provider: "New" } }));
    assert.equal(await second, true);
    old.resolve(ok({ media: { ...song("song0"), provider: "Old" } }));
    assert.equal(await first, false);
    assert.equal(e.queue.currentMedia.provider, "New");
    for (const invalid of [
        song("wrong"),
        { type: "album", publicId: "song0" },
        { type: "video", publicId: "song0" },
    ]) {
        const pending = e.queue.refreshDownloadedMediaAsync("song0");
        e.take("getMediaAsync").resolve(ok({ media: invalid }));
        assert.equal(await pending, false);
        assert.equal(e.queue.currentMedia.provider, "New");
    }
    e.queue.stop();
});

test("reorders the visible random queue without moving a different sorted occurrence", async () => {
    const e = setup({ seed: page({ ids: [0, 1, 2] }) });
    await e.queue.init();
    e.queue.randomQueue = [
        { ...e.queue.sortedQueue[2], randomIndex: 0 },
        { ...e.queue.sortedQueue[0], randomIndex: 1 },
        { ...e.queue.sortedQueue[1], randomIndex: 2 },
    ];
    e.runtime.userManager.queueTypeAtom.set("RANDOM");
    e.queue.updateQueue();
    const current = e.queue.currentQueueMediaId;
    const loads = e.calls.loads;
    const moving = e.queue.reorderQueueItemsAsync(2, 1);
    const request = e.take("moveQueueItem");
    assert.equal(request.args[0], "song2");
    assert.equal(request.args[1], "0");
    assert.equal(request.args[2].destinationIndex, 2);
    assert.equal(request.args[2].queueType, "RANDOM");
    request.resolve(ok({}));
    assert.equal(await moving, true);
    assert.deepEqual(
        Array.from(e.queue.queue, (i) => i.queueMediaId),
        [0, 1, 2]
    );
    assert.deepEqual(
        Array.from(e.queue.sortedQueue, (i) => i.queueMediaId),
        [0, 1, 2]
    );
    assert.equal(e.queue.currentQueueMediaId, current);
    assert.equal(e.calls.loads, loads);
    e.queue.stop();
});

test("reorders loaded queue items by occurrence identity without loading missing pages", async () => {
    const e = setup({ seed: page({ ids: [0, 1], total: 4 }) });
    await e.queue.init();
    const moving = e.queue.reorderQueueItemsAsync(0, 1);
    const request = e.take("moveQueueItem");
    assert.equal(request.args[0], "song0");
    assert.equal(request.args[1], "0");
    assert.equal(request.args[2].destinationIndex, 1);
    assert.equal(request.args[2].queueType, "SORTED");
    assert.equal(
        e.requests.some(({ name }) => name === "getQueue"),
        false
    );
    request.resolve(ok({}));
    assert.equal(await moving, true);
    assert.deepEqual(
        Array.from(e.queue.queue, (i) => i.queueMediaId),
        [1, 0]
    );
    e.queue.stop();
});

for (const [from, to, edge, expected] of [
    [0, 2, "before", [1, 0, 2]],
    [0, 2, "after", [1, 2, 0]],
    [2, 0, "before", [2, 0, 1]],
    [2, 0, "after", [0, 2, 1]],
])
    test(`explicit ${edge} placement preserves the highlighted queue boundary (${from} to ${to})`, async () => {
        const e = setup({ seed: page({ ids: [0, 1, 2] }) });
        await e.queue.init();
        const current = e.queue.currentQueueMediaId,
            loads = e.calls.loads;
        const moving = e.queue.reorderQueueItemsAsync(from, to, edge);
        e.take("moveQueueItem").resolve(ok({}));
        assert.equal(await moving, true);
        assert.deepEqual(
            Array.from(e.queue.queue, (item) => item.queueMediaId),
            expected
        );
        assert.equal(e.queue.currentQueueMediaId, current);
        assert.equal(e.calls.loads, loads);
        e.queue.stop();
    });

test("collection selection publishes immediate feedback without replacing playing media before the response", async () => {
    const e = setup();
    await e.queue.init();
    const previous = e.queue.currentMedia;
    const chosen = song("chosen");
    const pending = e.queue.playCollection("collection", "chosen", chosen);
    const response = e.take("createCollectionQueue");
    assert.equal(e.queue.pendingSelectionAtom.get(), chosen);
    assert.equal(e.queue.currentMedia, previous);
    assert.equal(e.calls.plays, 0);
    response.resolve(fail());
    await pending;
    assert.equal(e.queue.pendingSelectionAtom.get(), undefined);
    assert.equal(e.queue.currentMedia, previous);
    e.queue.stop();
});
test("an old response cannot clear feedback for a newer selection and cleanup clears it", async () => {
    const e = setup();
    await e.queue.init();
    const first = e.queue.playCollection("one", "a", song("a"));
    const old = e.take("createCollectionQueue");
    const chosen = song("b");
    const second = e.queue.playCollection("two", "b", chosen);
    const latest = e.take("createCollectionQueue");
    old.resolve(fail());
    await first;
    assert.equal(e.queue.pendingSelectionAtom.get(), chosen);
    e.queue.stop();
    assert.equal(e.queue.pendingSelectionAtom.get(), undefined);
    latest.resolve(fail());
    await second;
    assert.equal(e.queue.pendingSelectionAtom.get(), undefined);
});

test("guest startup and refresh never read an account queue", async () => {
    const e = setup({ seed: undefined, web: true });
    e.runtime.userManager.loggedInAtom.set(false);
    e.queue.reset();
    await e.queue.init();
    await e.queue.refreshAsync();
    assert.equal(e.requests.length, 0);
    assert.equal(e.queue.readyAtom.get(), true);
});

test("guests resolve collection contents and edit, reorder and advance their local queue", async () => {
    const e = setup({ web: true });
    e.runtime.userManager.loggedInAtom.set(false);
    await e.queue.init();
    const playing = e.queue.playCollection("shared-album", "song1");
    await flush();
    e.take("resolveCollectionQueue").resolve(ok(page({ ids: [0, 1, 2] })));
    await playing;
    assert.equal(e.queue.currentMedia.publicId, "song1");
    assert.equal(e.queue.queue.length, 3);
    e.queue.skipForward();
    assert.equal(e.queue.currentMedia.publicId, "song2");
    e.queue.addMediaToEnd(song("extra"));
    e.queue.reorderQueue(3, 0);
    assert.equal(e.queue.queue[0].media.publicId, "extra");
    e.queue.removeMediaFromQueue(song("extra"));
    assert.equal(e.queue.queue.length, 3);
    assert.equal(e.requests.length, 0);
    e.queue.stop();
});

test("updating a paged queue never publishes a partial replacement or demands more pages", async () => {
    const e = setup({
        seed: page({ ids: [50, 51], offset: 50, total: 10000 }),
    });
    await e.queue.init();
    e.queue.updateQueue();
    assert.equal(e.calls.snapshots, 0);
    assert.equal(e.requests.length, 0);
    assert.equal(e.errors.length, 0);
    assert.equal("isQueueFullyLoaded" in e.queue, false);
    e.queue.stop();
});

test("a refused paged insertion leaves the queue intact and fetches no pages", async () => {
    const e = setup({ seed: page({ total: 10000 }) });
    await e.queue.init();
    const previous = e.queue.queue;
    const adding = e.queue.addMediaNext(song("extra"));
    await flush();
    const request = e.take("insertQueueItems");
    assert.equal(request.args[0].position, "NEXT");
    assert.equal(e.queue.queue, previous);
    assert.equal(e.requests.length, 0);
    request.resolve(fail());
    await adding;
    assert.equal(e.queue.queue, previous);
    assert.equal(e.calls.snapshots, 0);
    assert.equal(e.requests.length, 0);
    assert.deepEqual(e.errors, ["failed"]);
    e.queue.stop();
});

test("wrapping a large queue fetches only the last page and retains a contiguous window", async () => {
    const e = setup({ seed: page({ ids: [0, 1], total: 10000, current: 0 }) });
    await e.queue.init();
    e.queue.skipBack();
    const read = e.take("getQueue");
    assert.equal(read.args[0], 9950);
    assert.equal(read.args[1], 50);
    read.resolve(
        ok(
            page({
                offset: 9950,
                ids: Array.from({ length: 50 }, (_, index) => 9950 + index),
                total: 10000,
            })
        )
    );
    await flush();
    assert.equal(e.queue.currentQueueMediaId, 9999);
    assert.equal(e.queue.queue.length, 50);
    assert.equal(e.requests.length, 0);
    e.queue.stop();
});

test("changing a paged queue's order fetches one page in the requested order", async () => {
    const e = setup({ seed: page({ ids: [0, 1], total: 10000 }) });
    await e.queue.init();
    e.runtime.userManager.queueTypeAtom.set("RANDOM");
    e.queue.updateQueue(true);
    const request = e.take("getQueue");
    assert.equal(request.args[0], undefined);
    assert.equal(request.args[1], 50);
    assert.equal(request.args[2], "RANDOM");
    const response = page({ ids: [0, 500], total: 10000 });
    response.queueType = "RANDOM";
    response.queue.forEach((item, index) => {
        item.randomIndex = index;
    });
    request.resolve(ok(response));
    await flush();
    assert.deepEqual(
        Array.from(e.queue.queue, (item) => item.queueMediaId),
        [0, 500]
    );
    assert.equal(e.calls.snapshots, 0);
    assert.equal(e.requests.length, 0);
    assert.equal(e.errors.length, 0);
    e.queue.stop();
});

test("temporary listening playback restores a paged queue without replacing unseen medias", async () => {
    const e = setup({
        seed: page({ ids: [50, 51], offset: 50, total: 10000, current: 50 }),
    });
    await e.queue.init();
    const snapshot = e.queue.captureListeningQueue();
    e.queue.setMedia([song("temporary")], "", false);
    assert.equal(e.calls.snapshots, 0);
    e.queue.restoreListeningQueue(snapshot);
    assert.equal(e.queue.queueTotalCount, 10000);
    assert.equal(e.queue.currentQueueMediaId, 50);
    assert.equal(e.calls.snapshots, 0);
    e.queue.stop();
});

for (const method of [
    "addListToQueueTopAsync",
    "addListToQueueRandomAsync",
    "addListToQueueBottomAsync",
]) {
    test(`${method} retains section bounds and occurrence identities in both queue orders`, async () => {
        const e = setup();
        await e.queue.init();
        e.queue.setMedia([song("initial")], "initial");
        const pending = e.queue[method]({
            type: "playlist",
            publicId: "concert-list",
        });
        const response = page({ prefix: "concert" });
        response.queue[1].media = response.queue[0].media;
        Object.assign(response.queue[0], { startTimeMs: 0, endTimeMs: 10000 });
        Object.assign(response.queue[1], {
            startTimeMs: 10000,
            endTimeMs: null,
        });
        e.take("resolveCollectionQueue").resolve(ok(response));
        await pending;
        const sorted = e.queue.sortedQueue.filter(
            (item) => item.media.publicId === "concert0"
        );
        const random = e.queue.randomQueue.filter(
            (item) => item.media.publicId === "concert0"
        );
        assert.equal(sorted.length, 2);
        for (const item of sorted) {
            const other = random.find(
                (entry) => entry.queueMediaId === item.queueMediaId
            );
            assert.equal(other.startTimeMs, item.startTimeMs);
            assert.equal(other.endTimeMs, item.endTimeMs);
            const sent = e.calls.queueMessage.queue.find(
                (entry) => entry.queueMediaId === item.queueMediaId
            );
            assert.equal(sent.startTimeMs, item.startTimeMs);
            assert.equal(sent.endTimeMs, item.endTimeMs);
        }
        const section = sorted.find((item) => item.startTimeMs === 10000);
        e.queue.setQueueMediaId(section.queueMediaId);
        e.runtime.mediaPlayerManager.currentTime = 11;
        e.runtime.bookmarkManager.skipToNextBookmark = () => {
            throw new Error("Section next must use queue order");
        };
        e.runtime.bookmarkManager.skipToPrevBookmark = () => {
            throw new Error("Section previous must use queue order");
        };
        e.queue.skipBack();
        assert.notEqual(e.queue.currentQueueMediaId, section.queueMediaId);
        e.queue.setQueueMediaId(section.queueMediaId);
        e.runtime.mediaPlayerManager.currentTime = 14;
        e.queue.skipBack();
        assert.equal(e.queue.currentQueueMediaId, section.queueMediaId);
        assert.equal(e.runtime.mediaPlayerManager.currentTime, 10);
        e.queue.skipForward();
        assert.notEqual(e.queue.currentQueueMediaId, section.queueMediaId);
        e.queue.stop();
    });
}

test("cached collection playback preserves section bounds", async () => {
    const e = setup();
    await e.queue.init();
    const pending = e.queue.playCollection("concert-list");
    e.take("createCollectionQueue").resolve({ ...fail(), code: 0 });
    await flush();
    const response = page({ prefix: "concert" });
    Object.assign(response.queue[0], { startTimeMs: 12000, endTimeMs: 24000 });
    e.take("resolveCollectionQueue").resolve(ok(response));
    await pending;
    assert.equal(e.queue.currentQueueItem.startTimeMs, 12000);
    assert.equal(e.queue.currentQueueItem.endTimeMs, 24000);
    e.queue.reorderQueue(0, 1);
    assert.equal(e.queue.currentQueueItem.startTimeMs, 12000);
    assert.equal(e.queue.currentQueueItem.endTimeMs, 24000);
    e.queue.stop();
});

test("offline media resolution downloads a concert only once for all its sections", async () => {
    const e = setup();
    await e.queue.init();
    const pending = e.queue.getListMediasAsync({
        type: "playlist",
        publicId: "concert-list",
    });
    const response = page({ prefix: "concert" });
    response.queue[1].media = response.queue[0].media;
    e.take("resolveCollectionQueue").resolve(ok(response));
    const media = await pending;
    assert.equal(media.length, 1);
    assert.equal(media[0].publicId, "concert0");
    e.queue.stop();
});

for (const [method, position] of [
    ["addListToQueueTopAsync", "TOP"],
    ["addListToQueueRandomAsync", "RANDOM"],
    ["addListToQueueBottomAsync", "END"],
]) {
    test(`${method} inserts bounded occurrences without replacing the server queue`, async () => {
        const e = setup({ seed: page({ total: 10000 }) });
        await e.queue.init();
        const pending = e.queue[method]({
            type: "playlist",
            publicId: "concert-list",
        });
        const response = page({ prefix: "concert" });
        response.queue[1].media = response.queue[0].media;
        Object.assign(response.queue[0], { startTimeMs: 0, endTimeMs: 10000 });
        Object.assign(response.queue[1], {
            startTimeMs: 10000,
            endTimeMs: null,
        });
        e.take("resolveCollectionQueue").resolve(ok(response));
        await flush();
        const request = e.take("insertQueueItems");
        assert.equal(request.args[0].position, position);
        assert.deepEqual(Array.from(request.args[0].mediaPublicIds), [
            "concert0",
            "concert0",
        ]);
        assert.deepEqual(
            JSON.parse(JSON.stringify(request.args[0].timeBounds)),
            [
                { startTimeMs: 0, endTimeMs: 10000 },
                { startTimeMs: 10000, endTimeMs: null },
            ]
        );
        request.resolve(ok({}));
        await flush();
        response.total = 10002;
        e.take("getQueue").resolve(ok(response));
        await pending;
        assert.equal(e.queue.queueTotalCount, 10002);
        assert.equal(e.queue.queue[1].startTimeMs, 10000);
        assert.equal(e.calls.snapshots, 0);
        assert.equal(e.requests.length, 0);
        e.queue.stop();
    });
}

test("shuffle switches a server queue only after the new order is saved", async () => {
    const e = setup({ seed: page({ ids: [0, 1, 2, 3], current: 1 }) });
    const user = new e.context.fixture.BaseUserManager();
    user.seedSession({
        username: "test",
        queueType: "SORTED",
        repeatMode: "OFF",
    });
    e.runtime.userManager = user;
    await user.init();

    for (const [mode, order] of [
        ["RANDOM", [1, 0, 2, 3]],
        ["SORTED", [0, 1, 2, 3]],
        ["RANDOM", [1, 3, 0, 2]],
    ]) {
        user.toggleRandomQueue();
        const change = e.take("changeQueueType");
        assert.equal(change.args[0].queueType, mode);
        assert.equal(
            e.requests.some(({ name }) => name === "getQueue"),
            false
        );
        if (mode === "SORTED") {
            for (const listener of e.handlers.get("queue_type"))
                listener({ queueType: mode, refreshQueue: true });
        }
        change.resolve(ok({}));
        await flush();

        const refresh = e.take("getQueue");
        assert.equal(refresh.args[2], mode);
        assert.equal(
            e.requests.some(({ name }) => name === "getQueue"),
            false
        );
        const result = page({ ids: [0, 1, 2, 3], current: 1 });
        result.queueType = mode;
        if (mode === "RANDOM")
            result.queue.forEach((item) => {
                item.randomIndex = order.indexOf(item.queueMediaId);
            });
        refresh.resolve(ok(result));
        await flush();

        assert.equal(user.queueType, mode);
        assert.deepEqual(
            Array.from(e.queue.queue, (item) => item.queueMediaId),
            order
        );
        assert.equal(e.queue.currentQueueMediaId, 1);
    }
    assert.equal(e.calls.snapshots, 0);
    assert.equal(e.calls.loads, 0);
});

test("Folder playback includes descendants once and skips unrelated collections", async () => {
    const e = setup();
    const manager = new e.context.fixture.LibraryPlaybackManager();
    manager.toggleFolder("root");
    e.take("getUserLibraryMedias").resolve(
        ok({
            folders: [
                { publicId: "nested", parentPublicId: "child" },
                { publicId: "child", parentPublicId: "root" },
                { publicId: "outside", parentPublicId: null },
            ],
            songs: [
                { item: song("one"), folderPublicId: "root" },
                { item: song("loose"), folderPublicId: null },
            ],
            videos: [],
            stations: [],
            albums: [{ item: { publicId: "album" }, folderPublicId: "nested" }],
            playlists: [
                { item: { publicId: "other" }, folderPublicId: "outside" },
            ],
        })
    );
    await flush();
    const request = e.take("resolveCollectionQueue");
    assert.deepEqual(request.args, ["album"]);
    request.resolve(
        ok({ queue: [{ media: song("one") }, { media: song("two") }] })
    );
    await flush();
    await flush();
    assert.deepEqual(
        Array.from(e.queue.queue, ({ media }) => media.publicId).sort(),
        ["one", "two"]
    );
    assert.equal(e.queue.currentListAtom.get(), "folder:root");
    let toggled = false;
    e.runtime.mediaPlayerManager.togglePlayPauseOrSetMedia = () => {
        toggled = true;
    };
    manager.toggleFolder("root");
    assert.equal(toggled, true);
});

test("Listed media plays with its collections, and stations only on their own", async () => {
    const station = (id) => ({ ...song(id), type: "station" });
    const e = setup();
    const manager = new e.context.fixture.LibraryPlaybackManager();
    const played = () =>
        Array.from(e.queue.queue, ({ media }) => media.publicId).sort();
    void manager.playMediasAsync("library:mixed", [
        song("one"),
        { publicId: "artist", type: "artist" },
        { publicId: "album", type: "album" },
        station("station"),
        { ...song("missing"), downloaded: false },
    ]);
    await flush();
    const request = e.take("resolveCollectionQueue");
    assert.deepEqual(request.args, ["album"]);
    request.resolve(
        ok({ queue: [{ media: song("one") }, { media: song("two") }] })
    );
    await flush();
    await flush();
    assert.deepEqual(played(), ["one", "two"]);
    assert.equal(e.queue.currentListAtom.get(), "library:mixed");

    await manager.playMediasAsync("library:radio", [station("station")]);
    assert.deepEqual(played(), ["station"]);
});

test("Chart hover and navigation share requests, allow retry and isolate accounts", async () => {
    const e = setup();
    let username = "one";
    e.runtime.userManager.sessionAtom = { get: () => ({ username }) };
    const request = e.queue.loadSpotifyChart("spain");
    assert.equal(e.queue.loadSpotifyChart("spain"), request);
    e.take("getSpotifyChart").resolve(ok({ tracks: [], songs: [] }));
    await request;
    assert.equal(e.queue.loadSpotifyChart("spain"), request);
    const retry = e.queue.loadSpotifyChart("spain", true);
    assert.notEqual(request, retry);
    e.take("getSpotifyChart").resolve(
        ok({ tracks: [song("test")], songs: [] })
    );
    await retry;
    assert.equal(e.queue.loadSpotifyChart("spain"), retry);
    username = "two";
    assert.notEqual(e.queue.loadSpotifyChart("spain"), retry);
    e.take("getSpotifyChart").resolve(ok({ tracks: [], songs: [] }));
    assert.equal(e.requests.length, 0);
});

test("Playlist pager preserves chart order, searches locally and retries missing charts", async () => {
    const e = setup();
    const { CollectionPager, CollectionTree } = e.context.fixture;
    e.runtime.userManager.sessionAtom = {
        get: () => ({ username: "listener" }),
    };
    e.runtime.vocabularyManager.vocabulary.HOME_CHART_UNAVAILABLE =
        "unavailable";
    const pager = new CollectionPager("chart/spain");
    const tree = new CollectionTree(pager, {
        showMediaImage: true,
        showMediaIndex: false,
    });
    tree.start();
    const load = pager.load();
    e.take("getSpotifyChart").resolve(ok({ tracks: [], songs: [] }));
    await load;
    assert.equal(pager.state.get().error, "unavailable");
    const retry = pager.retry();
    const external = {
        name: "External",
        providerUrl: "first",
        artists: [{ name: "Artist" }],
    };
    const local = {
        ...song("downloaded"),
        name: "Local",
        artists: [],
        providerUrl: "second",
    };
    e.take("getSpotifyChart").resolve(
        ok({ tracks: [external, local], songs: [local] })
    );
    await retry;
    assert.equal(pager.state.get().total, 2);
    assert.deepEqual(
        Array.from(tree.rows.get(), (r) => r.kind),
        ["controls", "external", "media", "footer"]
    );
    await pager.load(0, "ARTIST");
    assert.equal(pager.state.get().total, 1);
    assert.equal(tree.rows.get()[1].track, external);
    assert.equal(e.requests.length, 0);
    tree.stop();
    pager.dispose();
});
