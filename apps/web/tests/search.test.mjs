/* eslint @typescript-eslint/explicit-function-return-type: "off" */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createElement } from "react";
import { build } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const { outputFiles } = await build({
    stdin: {
        contents: `export {SearchManager} from './lib/managers/searchManager'; export {default as ProviderTag} from './components/ProviderTag/ProviderTag'; export {getActionsForMedia} from './components/MediaContextMenu/mediaContextMenuActions'; export {getSearchAlbumPath,getSearchPlaybackId,getSearchCollectionPath} from '@rockit/shared';`,
        resolveDir: new URL("../", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "module",
    external: ["react", "react/jsx-runtime"],
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
    plugins: [
        {
            name: "http",
            setup(b) {
                b.onResolve(
                    { filter: /^@\/lib\/(http|rockit\/rockIt)$/ },
                    (args) => ({
                        path: args.path,
                        namespace: "mock",
                    })
                );
                b.onLoad({ filter: /.*/, namespace: "mock" }, ({ path }) => ({
                    contents: path.endsWith("rockIt")
                        ? "export const rockIt = globalThis.rockIt;"
                        : "export const Http = globalThis.http;",
                }));
            },
        },
    ],
});
const ok = (result) => ({ isOk: () => true, result });
const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
};
const item = (name, extra = {}) => ({
    type: "song",
    name,
    providerUrl: `/song/${name}`,
    artists: [{ name: "Artist", url: "/artist" }],
    provider: "one",
    downloaded: false,
    ...extra,
});
function setup(count = 1, demand = false) {
    const calls = [],
        timers = new Map();
    let timerId = 0;
    const providers = Array.from({ length: count }, (_, i) => ({
        id: String(i + 1),
        name: String(i + 1),
        onDemand: demand && i === count - 1,
    }));
    const http = {
        searchProvidersAsync: async () => ok({ providers }),
        searchProviderAsync: (payload) =>
            new Promise((resolve) => calls.push({ payload, resolve })),
    };
    const playback = [];
    const rockIt = {
        queueManager: {
            setMedia: (...args) => playback.push(["queue", ...args]),
            moveToMedia: (id) => playback.push(["move", id]),
        },
        mediaPlayerManager: { play: () => playback.push(["play"]) },
        notificationManager: {
            notifyError: (message) => playback.push(["error", message]),
        },
        vocabularyManager: {
            vocabulary: { ERROR_GETTING_MEDIA: "Cannot play song" },
        },
    };
    const context = vm.createContext({
        require: createRequire(import.meta.url),
        rockIt,
        console,
        process: { env: { NODE_ENV: "test" } },
        http,
        setTimeout: (fn) => {
            const id = ++timerId;
            timers.set(id, fn);
            return id;
        },
        clearTimeout: (id) => timers.delete(id),
    });
    vm.runInContext(outputFiles[0].text, context);
    return {
        manager: new context.module.SearchManager(),
        context,
        ProviderTag: context.module.ProviderTag,
        getActionsForMedia: context.module.getActionsForMedia,
        getSearchAlbumPath: context.module.getSearchAlbumPath,
        getSearchPlaybackId: context.module.getSearchPlaybackId,
        getSearchCollectionPath: context.module.getSearchCollectionPath,
        calls,
        http,
        playback,
        timers,
        fire: () => {
            const pending = [...timers.values()];
            timers.clear();
            pending.forEach((fn) => fn());
        },
    };
}
const respond = (call, results = [], hasMoreTypes = []) =>
    call.resolve(ok({ results, hasMoreTypes }));

test("album results offer download first and open catalogued editions", () => {
    const { getActionsForMedia, getSearchAlbumPath } = setup();
    const remote = item("Album", { type: "album", searchResult: true });
    const local = { ...remote, publicId: "album-1", downloaded: true };
    const actions = (media, authenticated = true) =>
        Array.from(
            getActionsForMedia(media, "search", authenticated),
            (action) => action.id
        ).filter(Boolean);

    assert.deepEqual(actions(remote), [
        "downloadSearchResult",
        "downloadSearchResultAndAddToLibrary",
        "addToPlaylistAndDownload",
        "addToPlaylist",
        "addToLibrary",
    ]);
    assert.equal(getSearchAlbumPath(remote), undefined);
    assert.equal(getSearchAlbumPath(local), "/album/album-1");
    assert.equal(
        getSearchAlbumPath({ ...remote, url: "/rockit/album/album-2" }),
        "/album/album-2"
    );
    assert.deepEqual(actions(local), [
        "navigate",
        "playList",
        "addToPlaylist",
        "addToLibrary",
    ]);
    assert.deepEqual(actions(local, false), ["navigate", "playList"]);
    assert.deepEqual(actions({ ...local, downloaded: false }).slice(0, 2), [
        "navigate",
        "downloadSearchResult",
    ]);
});

test("debounces, gives immediate feedback and ignores one-character queries", async () => {
    const { manager, calls, timers, fire } = setup();
    manager.scheduleSearch("da");
    manager.scheduleSearch("daft");
    manager.scheduleSearch("daft ");
    assert.equal(manager.queryAtom.get(), "daft");
    assert.equal(manager.inputAtom.get(), "daft ");
    assert.equal(manager.searchingAtom.get(), true);
    assert.equal(timers.size, 1);
    assert.equal(calls.length, 0);
    fire();
    await flush();
    assert.equal(calls.length, 1);
    respond(calls[0]);
    await flush();
    manager.scheduleSearch("x");
    fire();
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(manager.searchingAtom.get(), false);
});
test("publishes fast results while another provider is still pending", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("music");
    await flush();
    respond(calls[0], [item("first")]);
    await flush();
    assert.equal(manager.resultsAtom.get().results[0].name, "first");
    assert.equal(manager.searchingAtom.get(), true);
    respond(calls[1], [item("second")]);
    await pending;
    assert.equal(manager.resultsAtom.get().results.length, 2);
    assert.equal(manager.searchingAtom.get(), false);
});
test("obsolete queries cannot publish or launch queued provider calls", async () => {
    const { manager, calls } = setup(3);
    const old = manager.search("older");
    await flush();
    const recent = manager.search("newer");
    await flush();
    respond(calls[0], [item("stale")]);
    respond(calls[1]);
    await old;
    assert.equal(calls.filter((c) => c.payload.query === "older").length, 2);
    respond(calls[2], [item("current")]);
    respond(calls[3]);
    await flush();
    respond(calls[4]);
    await recent;
    assert.equal(manager.resultsAtom.get().results.length, 1);
    assert.equal(manager.resultsAtom.get().results[0].name, "current");
});
test("clearing invalidates in-flight results", async () => {
    const { manager, calls } = setup();
    const pending = manager.search("music");
    await flush();
    manager.clearResults();
    respond(calls[0], [item("stale")]);
    await pending;
    assert.equal(manager.resultsAtom.get(), undefined);
    assert.equal(manager.searchingAtom.get(), false);
});
test("completed queries refresh local availability after a download", async () => {
    const { manager, calls } = setup();
    const pending = manager.search("Daft Punk");
    await flush();
    respond(calls[0], [item("song")]);
    await pending;
    const refresh = manager.search("daft punk");
    assert.equal(manager.resultsAtom.get().results.length, 1);
    await flush();
    assert.equal(calls.length, 2);
    respond(calls[1], [
        item("song", { downloaded: true, publicId: "local-song" }),
    ]);
    await refresh;
    assert.equal(manager.resultsAtom.get().results.length, 1);
    assert.equal(manager.resultsAtom.get().results[0].downloaded, true);
    assert.equal(manager.resultsAtom.get().results[0].publicId, "local-song");
});
test("expansion is on demand, coalesces scrolls, deduplicates and stops at the end", async () => {
    const { manager, calls } = setup();
    const pending = manager.search("music");
    await flush();
    respond(calls[0], [item("one")], ["song"]);
    await pending;
    assert.equal(calls.length, 1);
    const more = manager.loadMore("song");
    await flush();
    await manager.loadMore("song");
    assert.equal(calls.length, 2);
    assert.equal(calls[1].payload.limit, 30);
    assert.equal(calls[1].payload.mediaType, "song");
    respond(calls[1], [item("one"), item("two")]);
    await more;
    assert.equal(manager.resultsAtom.get().results.length, 2);
    await manager.loadMore("song");
    assert.equal(calls.length, 2);
});
test("errors preserve successful results and permit retry", async () => {
    const { manager, calls } = setup(2);
    const initial = manager.search("music");
    await flush();
    respond(calls[0], [item("available")]);
    calls[1].resolve({ isOk: () => false });
    await initial;
    assert.equal(manager.resultsAtom.get().results.length, 1);
    assert.equal(manager.errorAtom.get(), true);
    assert.equal(manager.searchingAtom.get(), false);
    const retry = manager.search("music");
    await flush();
    assert.equal(calls.length, 4);
    respond(calls[2]);
    respond(calls[3]);
    await retry;
    assert.equal(manager.errorAtom.get(), false);
});
test("deduplication prefers downloaded media", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("music");
    await flush();
    respond(calls[0], [item("song")]);
    respond(calls[1], [
        item("song", {
            downloaded: true,
            providerUrl: "/local/song",
            provider: "two",
        }),
    ]);
    await pending;
    assert.equal(manager.resultsAtom.get().results.length, 1);
    assert.equal(manager.resultsAtom.get().results[0].downloaded, true);
});

test("costly video searches require explicit intent", async () => {
    const { manager, calls } = setup(2, true);
    const initial = manager.search("music");
    await flush();
    assert.equal(calls.length, 1);
    respond(calls[0], [item("song")]);
    await initial;
    const video = manager.loadProvider("2");
    await flush();
    assert.equal(calls.length, 2);
    const duplicate = manager.loadProvider("2");
    await duplicate;
    assert.equal(calls.length, 2);
    respond(calls[1], [item("video", { type: "video" })]);
    await video;
    assert.equal(manager.resultsAtom.get().results.length, 2);
});

test("keeps every source available and card identity stable as providers arrive", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("music");
    await flush();
    respond(calls[1], [
        item("song", { provider: "two", providerUrl: "/two/song" }),
    ]);
    await flush();
    const first = manager.resultsAtom.get().results[0];
    const key = manager.getResultKey(first);
    respond(calls[0], [item("song", { downloaded: true })]);
    await pending;
    const result = manager.resultsAtom.get().results[0];
    assert.equal(manager.getResultKey(result), key);
    assert.equal(manager.getSources(result).length, 2);
    assert.equal(manager.getSources(result)[1].providerUrl, "/two/song");
    assert.equal(result.downloaded, true);
});

test("does not merge different editions within a provider or unrelated playlists", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("music");
    await flush();
    respond(calls[0], [
        item("song"),
        item("song", { providerUrl: "/edition" }),
        item("mix", { type: "playlist", providerUrl: "/playlist/one" }),
    ]);
    respond(calls[1], [
        item("song", { provider: "two", providerUrl: "/two" }),
        item("mix", {
            type: "playlist",
            provider: "two",
            providerUrl: "/playlist/two",
        }),
    ]);
    await pending;
    const results = manager.resultsAtom.get().results;
    assert.equal(results.length, 4);
    assert.equal(
        new Set(results.map((result) => manager.getResultKey(result))).size,
        4
    );
    assert.equal(manager.getSources(results[0]).length, 2);
});

test("search headings and accessibility labels contain no hardcoded text", () => {
    const root = fileURLToPath(
        new URL("../components/Search/", import.meta.url)
    );
    const files = [];
    const collect = (directory) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const path = `${directory}/${entry.name}`;
            if (entry.isDirectory()) collect(path);
            else if (path.endsWith(".tsx")) files.push(path);
        }
    };
    collect(root);
    for (const file of files) {
        const source = ts.createSourceFile(
            file,
            readFileSync(file, "utf8"),
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TSX
        );
        const visit = (node) => {
            if (ts.isJsxText(node))
                assert.ok(
                    !/\p{L}/u.test(node.text),
                    `Hardcoded visible text in ${file}: ${node.text.trim()}`
                );
            if (
                ts.isJsxAttribute(node) &&
                ["alt", "aria-label", "title", "placeholder"].includes(
                    node.name.getText(source)
                ) &&
                node.initializer &&
                ts.isStringLiteral(node.initializer)
            ) {
                assert.equal(
                    node.initializer.text,
                    "",
                    `Hardcoded accessible label in ${file}`
                );
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
});

test("unknown providers keep their name when no icon exists", () => {
    const { ProviderTag } = setup();
    const unknown = renderToStaticMarkup(
        createElement(ProviderTag, { name: "Custom Provider", iconOnly: true })
    );
    const spotify = renderToStaticMarkup(
        createElement(ProviderTag, { name: "Spotify", iconOnly: true })
    );
    assert.ok(unknown.includes("Custom Provider"));
    assert.ok(!unknown.includes("<svg"));
    assert.ok(spotify.includes("<svg"));
});

test("RockIt provider tags support an accessible icon and a named variant", () => {
    const { ProviderTag } = setup();
    for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(
            createElement(ProviderTag, { name: "RockIt", iconOnly })
        );
        assert.ok(markup.includes('src="/rockit-logo.svg"'));
        assert.ok(markup.includes(`alt="${iconOnly ? "RockIt" : ""}"`));
        assert.equal(markup.includes("<span>RockIt</span>"), !iconOnly);
    }
});

test("SpotifyScrapper uses Spotify artwork in both provider tag variants", () => {
    const { ProviderTag } = setup();
    for (const iconOnly of [true, false]) {
        const render = (name) =>
            renderToStaticMarkup(
                createElement(ProviderTag, { name, iconOnly })
            );
        assert.equal(render("SpotifyScrapper"), render("Spotify"));
        assert.ok(render("SpotifyScrapper").includes("<svg"));
    }
});

test("downloaded search songs resolve their existing media before playback", async () => {
    const { manager, http, playback } = setup();
    const song = { publicId: "stored-song", downloaded: true, type: "song" };
    const requested = [];
    http.getSong = async (id) => {
        requested.push(id);
        return ok(song);
    };
    await manager.playDownloadedSong(
        item("Already here", { publicId: song.publicId, downloaded: true })
    );
    assert.deepEqual(requested, [song.publicId]);
    assert.equal(playback[0][0], "queue");
    assert.equal(playback[0][1][0], song);
    assert.equal(playback[1][1], song.publicId);
    assert.equal(playback[2][0], "play");
});

test("undownloaded, missing-id and non-song search items never request playback", async () => {
    const { manager, http, playback } = setup();
    http.getSong = async () => {
        throw new Error("Unexpected media request");
    };
    await manager.playDownloadedSong(
        item("Not downloaded", { publicId: "id" })
    );
    await manager.playDownloadedSong(item("No ID", { downloaded: true }));
    await manager.playDownloadedSong(
        item("Album", { type: "album", downloaded: true, publicId: "id" })
    );
    assert.equal(playback.length, 0);
});

test("stale downloaded search results report errors without replacing the queue", async () => {
    for (const response of [ok({ downloaded: false }), { isOk: () => false }]) {
        const { manager, http, playback } = setup();
        http.getSong = async () => response;
        await manager.playDownloadedSong(
            item("Stale", { downloaded: true, publicId: "id" })
        );
        assert.equal(playback.length, 1);
        assert.equal(playback[0][0], "error");
    }
});

test("the top result is the closest match across every media type", async () => {
    for (const kind of [
        "song",
        "album",
        "artist",
        "playlist",
        "video",
        "radio",
    ]) {
        const { manager, calls } = setup();
        const pending = manager.search("Beyoncé");
        await flush();
        respond(calls[0], [
            item("Beyonce live", { type: "song" }),
            item("Beyonce", { type: kind, providerUrl: "/best" }),
            item("Unrelated", { type: "album" }),
        ]);
        await pending;
        assert.equal(manager.resultsAtom.get().results[0].providerUrl, "/best");
    }
});

test("lyrics rank irrelevant titles and preserve relevance after deduplication", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("hello from the other side");
    await flush();
    respond(calls[0], [
        item("Hello live", { providerUrl: "/partial" }),
        item("Different title", { providerUrl: "/shared", lyricsScore: 0 }),
    ]);
    await flush();
    respond(calls[1], [
        item("Different title", { providerUrl: "/shared", lyricsScore: 0.9 }),
        item("Weaker match", { providerUrl: "/weak", lyricsScore: 0.2 }),
    ]);
    await pending;
    const results = manager.resultsAtom.get().results;
    assert.equal(results.length, 3);
    assert.equal(results[0].providerUrl, "/shared");
    assert.equal(results[0].lyricsScore, 0.9);
    assert.equal(results[1].providerUrl, "/weak");
});

test("an exact metadata match outranks lyrics and retains downloaded source", async () => {
    const { manager, calls } = setup(2);
    const pending = manager.search("Hello");
    await flush();
    respond(calls[0], [
        item("Other title", { lyricsScore: 0.99 }),
        item("Hello", { providerUrl: "/remote" }),
    ]);
    respond(calls[1], [
        item("Hello", {
            provider: "two",
            providerUrl: "/downloaded",
            downloaded: true,
            publicId: "local",
        }),
    ]);
    await pending;
    const results = manager.resultsAtom.get().results;
    assert.equal(results[0].name, "Hello");
    assert.equal(results[0].providerUrl, "/downloaded");
    assert.equal(manager.getSources(results[0]).length, 2);
});

test("search targets distinguish navigation, local playback, stations and unavailable results", () => {
    const { getSearchCollectionPath, getSearchPlaybackId } = setup();
    for (const type of ["song", "video"]) {
        const media = item("Title", { type, publicId: "local" });
        assert.equal(getSearchPlaybackId(media), undefined);
        assert.equal(
            getSearchPlaybackId({ ...media, downloaded: true }),
            "local"
        );
    }
    const radio = item("Radio", {
        type: "radio",
        searchResult: true,
        providerUrl: "/radio/station-1/",
    });
    assert.equal(getSearchPlaybackId(radio), "station-1");
    assert.equal(
        getSearchPlaybackId({ ...radio, publicId: "station-2" }),
        "station-2"
    );
    const playlist = item("List", { type: "playlist", publicId: "p" });
    assert.equal(getSearchCollectionPath(playlist), undefined);
    assert.equal(
        getSearchCollectionPath({ ...playlist, downloaded: true }),
        "/playlist/p"
    );
    assert.equal(
        getSearchPlaybackId({ ...playlist, downloaded: true }),
        undefined
    );
});

test("Spotify hover only ducks audible previews and cancels stale work", async () => {
    const { manager, context, http, fire, timers } = setup();
    const events = [];
    let resolvePreview, audio, frame, volumeListener;
    const player = context.rockIt.mediaPlayerManager;
    player.volumeAtom = {
        get: () => 0.6,
        listen(fn) {
            volumeListener = fn;
            return () => {
                volumeListener = null;
            };
        },
    };
    player.setPreviewDucking = (enabled) => events.push(enabled);
    http.getSpotifyPreview = () =>
        new Promise((resolve) => {
            resolvePreview = resolve;
        });
    context.window = new EventTarget();
    context.document = new EventTarget();
    context.requestAnimationFrame = (fn) => {
        frame = fn;
        return 1;
    };
    context.cancelAnimationFrame = () => {};
    context.Audio = class {
        constructor() {
            audio = this;
        }
        play() {
            return Promise.resolve();
        }
        pause() {
            this.paused = true;
        }
        removeAttribute() {}
        load() {}
    };
    const style = new Map();
    const element = {
        isConnected: true,
        style: {
            setProperty: (key, value) => style.set(key, value),
            removeProperty: (key) => style.delete(key),
        },
        setAttribute() {},
        removeAttribute() {},
    };
    const sources = [
        item("other"),
        item("test", {
            providerUrl:
                "https://open.spotify.com/track/0123456789abcdefghijAB",
        }),
    ];
    const hover = () => manager.preview.hover(element, sources);
    const response = ok({ previewUrl: "https://p.scdn.co/mp3-preview/abc" });
    hover()();
    assert.equal(timers.size, 0);
    const cancel = hover();
    fire();
    cancel();
    resolvePreview(response);
    await flush();
    assert.equal(audio, undefined);
    const leave = hover();
    fire();
    resolvePreview(response);
    await flush();
    assert.deepEqual(events, []);
    audio.currentTime = 15;
    audio.duration = 31;
    audio.onplaying();
    assert.deepEqual(events, [true]);
    assert.equal(style.get("--preview-offset"), "50");
    volumeListener(0.35);
    assert.equal(audio.volume, 0.35);
    audio.onwaiting();
    audio.onplaying();
    audio.currentTime = 30;
    frame();
    leave();
    assert.deepEqual(events, [true, false, true, false]);
    assert.equal(volumeListener, null);
    assert.equal(audio.paused, true);
    assert.equal(style.size, 0);
});

test("only stored songs with an album offer going to it", () => {
    const { getActionsForMedia } = setup();
    const offered = (media, authenticated = true) =>
        Array.from(
            getActionsForMedia(media, "queue", authenticated),
            (action) => action.id
        ).includes("goToAlbum");
    const album = { type: "album", publicId: "album-1", url: "/album/album-1" };
    const song = { type: "song", publicId: "song-1", name: "Song" };

    assert.equal(offered({ ...song, album }), true);
    assert.equal(offered({ ...song, album }, false), true);
    assert.equal(offered(song), false);
    assert.equal(offered({ ...song, type: "video" }), false);
    assert.equal(offered({ ...song, searchResult: true }), false);
});
