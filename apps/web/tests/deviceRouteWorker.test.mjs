import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

const stub = (contents) => ({ contents, loader: "js" });
const { outputFiles } = await build({
    entryPoints: [new URL("../app/sw.ts", import.meta.url).pathname],
    bundle: true,
    write: false,
    format: "iife",
    plugins: [
        {
            name: "stubs",
            setup(builder) {
                builder.onResolve(
                    {
                        filter: /^(serwist|@serwist\/turbopack\/worker|@\/lib\/offline\/db)$/,
                    },
                    (args) => ({ path: args.path, namespace: "stub" })
                );
                builder.onLoad({ filter: /.*/, namespace: "stub" }, (args) => {
                    if (args.path === "serwist")
                        return stub(`
                            export class Serwist {
                                constructor(options) { self.options = options; }
                                matchPrecache(url) { return self.precached(url); }
                                addEventListeners() {}
                            }
                            export class CacheableResponsePlugin {} export class CacheFirst {}
                            export class ExpirationPlugin {} export class NetworkFirst {}
                            export class NetworkOnly {} export class StaleWhileRevalidate {}`);
                    if (args.path.endsWith("db"))
                        return stub(
                            "export const loadSessionOffline = () => self.session();"
                        );
                    return stub("export const defaultCache = [];");
                });
            },
        },
    ],
});

function worker({ session = null, shell = "shell", online = true } = {}) {
    const self = {
        location: { origin: "https://rockit.test" },
        addEventListener() {},
        session: async () => session,
        precached: async (url) =>
            url === "/app-shell" ? shell : url === "/~offline" && "offline",
    };
    vm.runInNewContext(outputFiles[0].text, {
        self,
        URL,
        Request,
        Response,
        fetch: async () => {
            if (!online) throw new TypeError("offline");
            return "server";
        },
    });
    const [route] = self.options.runtimeCaching;
    return {
        options: self.options,
        matches: (path, mode = "navigate", sameOrigin = true) =>
            route.matcher({
                url: new URL(path, "https://rockit.test"),
                request: { mode },
                sameOrigin,
            }),
        open: () => route.handler({ event: {}, request: {} }),
    };
}

test("only navigations to device routes open from the shell", () => {
    const { matches } = worker();
    assert.equal(matches("/library"), true);
    assert.equal(matches("/playlist/x?media=y"), true);
    assert.equal(matches("/library", "cors"), false);
    assert.equal(matches("/search"), false);
    assert.equal(matches("/library", "navigate", false), false);
});

test("the shell answers only for a user signed in on this device", async () => {
    assert.equal(await worker({ session: {} }).open(), "shell");
    assert.equal(await worker().open(), "server");
    assert.equal(await worker({ session: {}, shell: null }).open(), "server");
    assert.equal(await worker({ online: false }).open(), "offline");
});

test("the shell is stored without the user's cookies", async () => {
    const [plugin] = worker().options.precacheOptions.plugins;
    const fetched = await plugin.requestWillFetch({
        request: new Request("https://rockit.test/app-shell"),
    });
    assert.equal(fetched.credentials, "omit");
    const other = new Request("https://rockit.test/logo.png");
    assert.equal(await plugin.requestWillFetch({ request: other }), other);
});

const bundle = await build({
    entryPoints: [
        new URL("../lib/device/deviceRoutes.ts", import.meta.url).pathname,
    ],
    bundle: true,
    write: false,
    format: "esm",
});
const { isDeviceHref, matchDeviceRoute } = await import(
    `data:text/javascript,${encodeURIComponent(bundle.outputFiles[0].text)}`
);

test("matches the screens this device renders from its own copy", () => {
    assert.deepEqual(matchDeviceRoute("/library/"), { screen: "library" });
    assert.deepEqual(matchDeviceRoute("/playlist/liked"), { screen: "liked" });
    assert.deepEqual(matchDeviceRoute("/playlist/a%20b"), {
        screen: "playlist",
        publicId: "a b",
    });
    assert.deepEqual(matchDeviceRoute("/album/x"), {
        screen: "album",
        publicId: "x",
    });
});

test("leaves every other path to the server", () => {
    for (const path of [
        "/",
        "/search",
        "/artist/x",
        "/playlist",
        "/playlist/most-listened",
        "/playlist/year-recap",
        "/playlist/x/edit",
        "/playlist/%",
        "/library/x",
        "/app-shell",
    ])
        assert.equal(matchDeviceRoute(path), null, path);
});

test("ignores a link's query but never matches another origin", () => {
    assert.equal(isDeviceHref("/album/x?media=y#z"), true);
    assert.equal(isDeviceHref("//evil.test/library"), false);
    assert.equal(isDeviceHref("https://evil.test/library"), false);
});
