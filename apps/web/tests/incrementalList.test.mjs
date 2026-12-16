import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createElement, useState } from "react";
import { build } from "esbuild";
import { renderToString } from "react-dom/server";

const { outputFiles } = await build({
    stdin: {
        contents: `export { useIncrementalList } from '@/hooks/useIncrementalList';`,
        resolveDir: new URL("../", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    external: ["react"],
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
});

function setup() {
    const context = vm.createContext({
        module: { exports: {} },
        require: createRequire(import.meta.url),
    });
    vm.runInContext(outputFiles[0].text, context);
    return { context, ...context.module.exports };
}

test("incremental lists tolerate fresh arrays and reset the visible count", () => {
    const { useIncrementalList } = setup();
    const counts = [];
    function Probe() {
        const [stage, setStage] = useState(0);
        const length = stage === 1 ? 1 : 300;
        const items = Array.from({ length }, (_, index) => index);
        counts.push(useIncrementalList(items, false).length);
        if (stage < 2) setStage(stage + 1);
        return null;
    }
    assert.doesNotThrow(() => renderToString(createElement(Probe)));
    assert.deepEqual(counts, [200, 1, 200]);
});
