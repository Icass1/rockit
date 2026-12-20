import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = fileURLToPath(new URL("..", import.meta.url));
const state = {
    calls: [],
    refs: [],
    errors: [],
    success: [],
    status: {},
};
globalThis.__libraryDndTest = {
    rockIt: {
        vocabularyManager: {
            vocabulary: {
                LIBRARY_DROP_OWNER_ONLY: "owner only",
                LIBRARY_DROP_SUCCESS: "{media} to {playlist}",
            },
        },
        notificationManager: {
            notifyError: (message) => state.errors.push(message),
            notifySuccess: (message) => state.success.push(message),
        },
        eventManager: { dispatchEvent: () => {} },
    },
    state,
};
const fixtures = {
    "@/lib/http": "export const Http = {};",
    "@/lib/rockit/rockIt":
        "export const rockIt = globalThis.__libraryDndTest.rockIt;",
    "@/lib/offline/store": `const state=globalThis.__libraryDndTest.state;
        export const offlineStatusMap={get:()=>state.status};
        export async function addSongPlaylistRef(id,playlist){state.refs.push({id,playlist});}
        export async function removeSongPlaylistRef(){}`,
    "@/lib/store": `export function createArrayAtom(initial){let value=initial;return{get:()=>value,set:v=>{value=v;},getReadonlyAtom(){return this;}};}`,
    "@rockit/shared":
        "export const EEvent={};export const EWebSocketMessage={};export const isSong=m=>m.type==='song';export const resolveFeaturedCollectionMedia=async()=>[];",
};
async function load(entry) {
    const result = await build({
        absWorkingDir: web,
        entryPoints: [entry],
        bundle: true,
        platform: "node",
        format: "esm",
        write: false,
        plugins: [
            {
                name: "fixtures",
                setup(builder) {
                    builder.onResolve({ filter: /^@/ }, (args) =>
                        fixtures[args.path]
                            ? { path: args.path, namespace: "fixtures" }
                            : undefined
                    );
                    builder.onLoad(
                        { filter: /.*/, namespace: "fixtures" },
                        (args) => ({
                            contents: fixtures[args.path],
                            loader: "js",
                        })
                    );
                },
            },
        ],
    });
    return import(
        `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
    );
}
const { PlaylistManager } = await load("lib/managers/playlistManager.ts");
const { isLibraryDragSource, dragThresholdReached, dragScrollSpeed } =
    await load("lib/utils/libraryDragDrop.ts");
const media = { type: "song", publicId: "song-1", name: "Song" };
const viewer = "me";
const playlist = (publicId, ownerPublicId, contributors = []) => ({
    publicId,
    name: `Playlist ${publicId}`,
    owner: { publicId: ownerPublicId },
    contributors,
});
const client = {
    mutate(name, args) {
        state.calls.push({ name, args });
        return String(state.calls.length);
    },
    onServerChanges: () => () => {},
};
function reset() {
    Object.assign(state, {
        calls: [],
        refs: [],
        errors: [],
        success: [],
        status: { "song-1": "downloaded" },
    });
}

test("only library songs and albums are drag sources", () => {
    assert.equal(isLibraryDragSource(media), true);
    assert.equal(isLibraryDragSource({ ...media, type: "album" }), true);
    for (const type of ["playlist", "station", "video", "artist"])
        assert.equal(isLibraryDragSource({ ...media, type }), false);
    assert.equal(isLibraryDragSource({ ...media, publicId: null }), false);
    assert.equal(isLibraryDragSource({ ...media, publicId: "" }), false);
});

test("small movement preserves clicks and scrolling stops outside the visible container", () => {
    assert.equal(dragThresholdReached(0, 0, 3, 4), false);
    assert.equal(dragThresholdReached(0, 0, 8, 0), true);
    assert.equal(dragScrollSpeed(-1, 0, 600), 0);
    assert.equal(dragScrollSpeed(601, 0, 600), 0);
    assert.equal(dragScrollSpeed(300, 0, 600), 0);
    assert(dragScrollSpeed(10, 0, 600) < 0);
    assert(dragScrollSpeed(590, 0, 600) > 0);
});

test("a playlist the viewer does not own, or a missing one, takes no drop", () => {
    reset();
    const manager = new PlaylistManager();
    const others = [
        playlist("theirs", "someone", [
            { userPublicId: viewer, role: "EDITOR" },
        ]),
    ];
    for (const id of ["theirs", "missing"])
        assert.equal(
            manager.dropLibraryMedia(client, viewer, others, media, id),
            false
        );
    assert.deepEqual(state.calls, []);
    assert.deepEqual(state.refs, []);
    assert.deepEqual(state.errors, ["owner only", "owner only"]);
});

test("an album drop is one addMedia mutation, owned by role or owner", () => {
    reset();
    const manager = new PlaylistManager();
    const owned = [
        playlist("own", viewer),
        playlist("shared", "someone", [
            { userPublicId: viewer, role: "OWNER" },
        ]),
    ];
    const album = { ...media, type: "album", publicId: "album-1" };
    assert.equal(
        manager.dropLibraryMedia(client, viewer, owned, album, "own"),
        true
    );
    assert.equal(
        manager.dropLibraryMedia(client, viewer, owned, album, "shared"),
        true
    );
    assert.deepEqual(
        state.calls.map(({ name, args }) => [
            name,
            args.playlistPublicId,
            args.mediaPublicId,
            args.type,
        ]),
        [
            ["playlist.addMedia", "own", "album-1", "album"],
            ["playlist.addMedia", "shared", "album-1", "album"],
        ]
    );
    assert.equal(state.success.length, 2);
    assert.equal(state.refs.length, 0);
});

test("a downloaded song keeps its offline playlist membership", () => {
    reset();
    const manager = new PlaylistManager();
    manager.dropLibraryMedia(
        client,
        viewer,
        [playlist("own", viewer)],
        media,
        "own"
    );
    assert.deepEqual(state.refs, [{ id: "song-1", playlist: "own" }]);
});
