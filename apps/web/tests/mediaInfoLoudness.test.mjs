import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const result = await build({
    absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
    stdin: {
        contents: `export { getMediaInfoSections } from "@rockit/shared/utils/mediaInfo";
            export { MediaInfoResponseSchema } from "@rockit/shared/dto";`,
        resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
});
const { getMediaInfoSections, MediaInfoResponseSchema } = await import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
);
const v = JSON.parse(
    readFileSync(
        new URL("../../../packages/shared/src/i18n/en.json", import.meta.url),
        "utf8"
    )
);
const song = {
    type: "song",
    name: "Song",
    publicId: "song-id",
    provider: "Rockit",
    artists: [],
    duration_ms: 1000,
};

function loudnessSection(loudness) {
    const info = MediaInfoResponseSchema.parse({ status: "ready", loudness });
    return getMediaInfoSections(song, info, v, "en").find(
        (section) => section.title === "Loudness"
    );
}

test("measured songs show loudness, peak and the gain the players apply", () => {
    assert.deepEqual(
        loudnessSection({
            status: "ready",
            integratedLufs: -8.24,
            truePeakDbtp: 0.81,
        }).rows,
        [
            { label: "Integrated loudness", value: "-8.2 LUFS" },
            { label: "True peak", value: "0.8 dBTP" },
            { label: "Normalization gain", value: "-5.8 dB" },
        ]
    );
    // Quiet songs are boosted only up to the peak ceiling (-1 dBTP).
    assert.deepEqual(
        loudnessSection({
            status: "ready",
            integratedLufs: -20,
            truePeakDbtp: -3,
        }).rows.at(-1),
        { label: "Normalization gain", value: "+2.0 dB" }
    );
});

test("songs without a measurement say why", () => {
    for (const [status, expected] of [
        ["pending", "Not measured yet"],
        ["silent", "Too quiet to measure"],
        ["failed", "Could not be measured"],
        ["disabled", "Not measured on this server"],
    ]) {
        assert.deepEqual(loudnessSection({ status }).rows, [
            { label: "Integrated loudness", value: expected },
        ]);
    }
});

test("media without loudness, such as videos or older servers, has no section", () => {
    assert.equal(loudnessSection(undefined), undefined);
    assert.equal(loudnessSection(null), undefined);
});
