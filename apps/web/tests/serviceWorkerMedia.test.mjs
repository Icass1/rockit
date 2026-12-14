import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
    entryPoints: [new URL("../app/sw.ts", import.meta.url).pathname],
    bundle: true,
    write: false,
    format: "iife",
    plugins: [
        {
            name: "mock-serwist",
            setup(builder) {
                builder.onResolve(
                    { filter: /^(serwist|@serwist\/turbopack\/worker)$/ },
                    (args) => ({ path: args.path, namespace: "mock" })
                );
                builder.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
                    contents:
                        args.path === "serwist"
                            ? `
                    export class Serwist { addEventListeners() { self.addEventListener('fetch', () => { self.routed++; }); } }
                    export class CacheableResponsePlugin {} export class CacheFirst {} export class ExpirationPlugin {}
                    export class NetworkFirst {} export class NetworkOnly {} export class StaleWhileRevalidate {}
                `
                            : "export const defaultCache = [];",
                    loader: "js",
                }));
            },
        },
    ],
});

function dispatch(request) {
    const listeners = [];
    const self = {
        location: { origin: "https://rockit.test" },
        routed: 0,
        addEventListener(type, listener) {
            if (type === "fetch") listeners.push(listener);
        },
    };
    vm.runInNewContext(outputFiles[0].text, { self });
    let stopped = false;
    const event = {
        request,
        stopImmediatePropagation() {
            stopped = true;
        },
    };
    for (const listener of listeners) {
        listener(event);
        if (stopped) break;
    }
    return { stopped, routed: self.routed };
}

function request(destination, range = false) {
    return {
        destination,
        headers: { has: (name) => name === "range" && range },
    };
}

test("media and range requests bypass service worker routing", () => {
    for (const input of [
        request("audio"),
        request("video"),
        request("", true),
    ]) {
        assert.deepEqual(dispatch(input), { stopped: true, routed: 0 });
    }
});

test("other requests still reach service worker routing", () => {
    for (const input of [request("document"), request("image"), request("")]) {
        assert.deepEqual(dispatch(input), { stopped: false, routed: 1 });
    }
});
