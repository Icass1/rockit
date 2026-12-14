import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
    stdin: {
        contents: "export * from './lib/services/mediaMetadata';",
        resolveDir: new URL("../", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "metadata",
    platform: "node",
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
});
const context = {};
vm.runInNewContext(
    `${outputFiles[0].text};globalThis.metadata = metadata;`,
    context
);
const { buildSharedMediaMetadata, describeSharedMedia } = context.metadata;

const song = {
    type: "song",
    publicId: "song-id",
    name: "Bohemian Rhapsody",
    imageUrl: "https://images.example/cover.png",
    artists: [{ name: "Queen" }],
    album: { name: "A Night at the Opera" },
};

test("song links preview their title, artists, album and cover", () => {
    const result = buildSharedMediaMetadata(song, "/?media=song-id");
    assert.equal(result.title, "Bohemian Rhapsody");
    assert.equal(result.description, "Queen · A Night at the Opera");
    assert.equal(result.openGraph.type, "music.song");
    assert.equal(result.openGraph.url, "/?media=song-id");
    assert.equal(result.openGraph.title, "Bohemian Rhapsody");
    assert.equal(
        result.openGraph.images[0].url,
        "https://images.example/cover.png"
    );
    assert.deepEqual(
        [...result.twitter.images],
        ["https://images.example/cover.png"]
    );
});

test("empty fields are left out of the description", () => {
    assert.equal(
        describeSharedMedia({
            type: "station",
            name: "Radio",
            imageUrl: "",
            country: " ",
            tags: "rock",
        }),
        "rock"
    );
    const result = buildSharedMediaMetadata(
        { type: "artist", name: "Queen", imageUrl: "", genre: null },
        "/?media=a"
    );
    assert.equal(result.description, undefined);
    assert.equal(result.openGraph.images, undefined);
});
