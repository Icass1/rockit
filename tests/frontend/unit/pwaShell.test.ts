import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { designTokens } from "@rockit/theme";
import { expect, it, vi } from "vitest";

const runFile = promisify(execFile);

// Both CLI runs copy and hash bundled artwork; allow for slower CI disks.
it("prepares an edge-to-edge PWA shell and handles cached and network navigation", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "rockit-pwa-"));
    try {
        await writeFile(
            path.join(directory, "index.html"),
            '<html><head><meta name="viewport" content="width=device-width"></head><body><div id="root"></div></body></html>'
        );
        await runFile(
            process.execPath,
            ["scripts/prepare-mobile-pwa.mjs", directory],
            { timeout: 10_000 }
        );
        await runFile(
            process.execPath,
            ["scripts/prepare-mobile-pwa.mjs", directory],
            { timeout: 10_000 }
        );
        const html = await readFile(path.join(directory, "index.html"), "utf8");
        const manifest = JSON.parse(
            await readFile(path.join(directory, "manifest.webmanifest"), "utf8")
        );
        expect(html.match(/name="viewport"/g)).toHaveLength(1);
        expect(html).toContain("viewport-fit=cover");
        expect(html).toContain(
            'name="apple-mobile-web-app-status-bar-style" content="black-translucent"'
        );
        expect(html).toContain(
            `html,body{background:${designTokens.themes.dark.background};`
        );
        expect(manifest.theme_color).toBe(designTokens.themes.dark.background);
        expect(html).toContain(
            `${designTokens.themes.dark.secondary} calc(100% - env(safe-area-inset-bottom, 0px))`
        );
        expect(manifest.orientation).toBe("portrait");
        expect(manifest.icons[0].sizes).toBe("512x512");
        expect(await readFile(path.join(directory, "icon.png"))).toEqual(
            await readFile("apps/mobile/assets/images/logo-512.png")
        );
        const workerSource = await readFile(
            path.join(directory, "sw.js"),
            "utf8"
        );
        let fetchHandler: (event: {
            request: Pick<Request, "url" | "method" | "headers" | "mode">;
            respondWith: (response: Promise<Response>) => void;
        }) => void;
        const shell = new Response("cached shell");
        const match = vi.fn<() => Promise<Response | undefined>>(
            async () => shell
        );
        const fetch = vi.fn(async () => new Response("network page"));
        const open = vi.fn(async () => ({ match }));
        runInNewContext(workerSource, {
            URL,
            fetch,
            caches: { open, match },
            self: {
                location: new URL("https://app.test"),
                addEventListener(type: string, handler: typeof fetchHandler) {
                    if (type === "fetch") fetchHandler = handler;
                },
            },
        });
        function request(pathname: string, mode: RequestMode = "navigate") {
            // Request does not allow constructing mode "navigate" in Node.
            let response!: Promise<Response>;
            fetchHandler({
                request: {
                    url: `https://app.test${pathname}`,
                    method: "GET",
                    headers: new Headers(),
                    mode,
                },
                respondWith: (result) => {
                    response = result;
                },
            });
            return response;
        }

        expect(await request("/")).toBe(shell);
        expect(fetch).not.toHaveBeenCalled();
        match.mockResolvedValueOnce(undefined);
        expect(await (await request("/")).text()).toBe("network page");
        open.mockRejectedValueOnce(new Error("storage unavailable"));
        expect(await (await request("/")).text()).toBe("network page");
        expect(await (await request("/library")).text()).toBe("network page");
        fetch.mockRejectedValueOnce(new Error("offline"));
        expect(await request("/library")).toBe(shell);
        match.mockRejectedValueOnce(new Error("storage unavailable"));
        open.mockRejectedValueOnce(new Error("storage unavailable"));
        expect(
            await (await request("/_expo/static/app.js", "cors")).text()
        ).toBe("network page");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}, 30_000);
