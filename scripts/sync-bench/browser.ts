import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

/**
 * Headless Chromium run of the sync benchmark, with IndexedDB storage:
 * node node_modules/tsx/dist/cli.mjs --tsconfig tests/frontend/tsconfig.json \
 *   scripts/sync-bench/browser.ts <dump.jsonl>
 * Set ``SYNC_BENCH_STORAGE=memory`` to keep the data in memory instead.
 * Set ``SYNC_BENCH_CHROMIUM`` to a Chromium executable to use one Playwright did
 * not install.
 */
async function main(): Promise<void> {
    const dumpPath = process.argv[2];
    if (!dumpPath)
        throw new Error("Pass the bootstrap dump written by the backend test");
    const bundle = await build({
        entryPoints: ["scripts/sync-bench/browserEntry.ts"],
        bundle: true,
        write: false,
        format: "iife",
        platform: "browser",
        target: "es2022",
        minify: true,
        tsconfig: "tests/frontend/tsconfig.json",
    });
    // A real server: the dump is too large for one DevTools protocol message.
    const script = bundle.outputFiles[0].text;
    const server = createServer((request, response) => {
        if (request.url === "/bench.js") {
            response.writeHead(200, { "content-type": "text/javascript" });
            response.end(script);
        } else if (request.url === "/dump.jsonl") {
            response.writeHead(200, { "content-type": "application/json" });
            createReadStream(dumpPath).pipe(response);
        } else {
            response.writeHead(200, { "content-type": "text/html" });
            response.end('<!doctype html><script src="/bench.js"></script>');
        }
    });
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
    );
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const browser = await chromium.launch({
        executablePath: process.env.SYNC_BENCH_CHROMIUM || undefined,
        args: [
            "--enable-precise-memory-info",
            "--js-flags=--expose-gc",
            "--disable-dev-shm-usage",
        ],
    });
    try {
        const page = await browser.newPage();
        page.on("crash", () =>
            process.stderr.write("sync bench: the page crashed\n")
        );
        page.on("pageerror", (error) =>
            process.stderr.write(`sync bench: ${error.message}\n`)
        );
        await page.goto(`${origin}/`);
        const storage =
            process.env.SYNC_BENCH_STORAGE === "memory"
                ? "memory"
                : "indexeddb";
        const result = await page.evaluate(
            ([url, kind]) => window.runSyncBench(url, kind),
            [`${origin}/dump.jsonl`, storage] as const
        );
        process.stdout.write(
            `${JSON.stringify({ browser: browser.version(), storage, ...result }, null, 2)}\n`
        );
    } finally {
        await browser.close();
        server.close();
    }
}

void main();
