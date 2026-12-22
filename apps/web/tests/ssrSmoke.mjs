// Run after a production build. Both child servers use ephemeral localhost ports.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const servers = [];
function start(args, environment, parsePort) {
    const child = spawn(process.execPath, args, {
        cwd: web,
        env: { ...process.env, ...environment },
        stdio: ["ignore", "pipe", "pipe"],
    });
    servers.push(child);
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(
            () => reject(new Error("Fixture server startup timed out")),
            20000
        );
        let output = "";
        child.on("error", reject);
        child.on("exit", (code) => {
            clearTimeout(timeout);
            if (code) reject(new Error(`Fixture server exited: ${code}`));
        });
        child.stdout.on("data", (data) => {
            output += data.toString();
            const port = parsePort(output);
            if (port) {
                clearTimeout(timeout);
                resolve(port);
            }
        });
        // Drain diagnostic output without logging environment-specific server configuration.
        child.stderr.on("data", () => {});
    });
}
try {
    const backend = await start(["tests/fixtures/ssrBackend.mjs"], {}, (text) =>
        Number(text.match(/"port":(\d+)/)?.[1])
    );
    const frontend = await start(
        ["node_modules/next/dist/bin/next", "start", "-p", "0"],
        { BACKEND_INTERNAL_URL: `http://127.0.0.1:${backend}` },
        (text) => Number(text.match(/Local:\s+http:\/\/localhost:(\d+)/)?.[1])
    );
    const startTime = Date.now();
    const response = await fetch(`http://127.0.0.1:${frontend}/`, {
        headers: { cookie: "session_id=fixture" },
        signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let firstContentMs;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
        if (firstContentMs === undefined && html.includes("SSR fixture song")) {
            firstContentMs = Date.now() - startTime;
            const state = await (
                await fetch(`http://127.0.0.1:${backend}/fixture/status`)
            ).json();
            assert.equal(
                state.discoveryCompleted,
                false,
                "Core content must stream before the slow provider finishes"
            );
        }
    }
    assert.match(html, /<html[^>]*lang="es"/);
    assert.match(html, /Biblioteca de prueba/);
    assert.match(html, /SSR fixture song/);
    assert.doesNotMatch(html, /<h2[^>]*>Listas de Spotify<\/h2>/);
    assert.match(html, /Top 50 España/);
    const footer = html.match(
        /<footer\b[^>]*id="app-footer"[\s\S]*?<\/footer>/
    )?.[0];
    assert.ok(
        footer,
        "Footer must be present in server HTML before JavaScript runs"
    );
    assert.match(footer, /SSR current song/);
    assert.match(footer, /Fixture artist/);
    assert.match(footer, /Fixture album/);
    assert.match(footer, /1:00/);
    assert.doesNotMatch(footer, /NO_MEDIA_PLAYING|No media playing/);
    assert.notEqual(firstContentMs, undefined);
    const state = await (
        await fetch(`http://127.0.0.1:${backend}/fixture/status`)
    ).json();
    for (const route of [
        "/user/session",
        "/user/queue",
        "/stats/home",
        "/vocabulary/user",
        "/recommendation/for-you?external=false",
        "/recommendation/for-you?external=true&mix=daily",
        "/recommendation/for-you?external=true&mix=weekly",
        "/spotify_scrapper/charts",
    ])
        assert.equal(state.calls[route], 1, route);
    assert.equal(state.calls["/spotify_scrapper/charts/spain"], undefined);
    const emptyResponse = await fetch(`http://127.0.0.1:${frontend}/`, {
        headers: { cookie: "session_id=fixture-empty" },
        signal: AbortSignal.timeout(15000),
    });
    assert.equal(emptyResponse.status, 200);
    const emptyHtml = await emptyResponse.text();
    const emptyFooter = emptyHtml.match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
    assert.ok(emptyFooter);
    assert.match(emptyFooter, /No media playing/);
    assert.doesNotMatch(emptyFooter, /SSR current song|NO_MEDIA_PLAYING/);
    const libraryResponse = await fetch(
        `http://127.0.0.1:${frontend}/library`,
        {
            headers: { cookie: "session_id=fixture", accept: "text/html" },
            signal: AbortSignal.timeout(15000),
        }
    );
    assert.equal(libraryResponse.status, 200);
    const libraryHtml = await libraryResponse.text();
    // The library renders from the sync engine's copy on the device. The server
    // sends its first view so no placeholder shows until that copy is read, but
    // never waits for the slow stats behind the top albums.
    assert.match(libraryHtml, /<h1[^>]*>Biblioteca de prueba<\/h1>/);
    assert.match(libraryHtml, /SSR library song/);
    assert.doesNotMatch(
        libraryHtml,
        /<section aria-busy="true"|SSR top album|<meta name="rockit-snapshot"/
    );
    const libraryState = await (
        await fetch(`http://127.0.0.1:${backend}/fixture/status`)
    ).json();
    assert.equal(libraryState.calls["/user/library/medias"], 1);
    assert.equal(libraryState.calls["/stats/user"] ?? 0, 0);
    // The service worker's request gets everything the first frame shows, and a
    // mark that tells it whether the page may be kept.
    const snapshot = async (cookie) =>
        (
            await fetch(`http://127.0.0.1:${frontend}/library`, {
                headers: { cookie, "x-rockit-snapshot": "1" },
                signal: AbortSignal.timeout(15000),
            })
        ).text();
    const kept = await snapshot("session_id=fixture");
    assert.match(kept, /<meta name="rockit-snapshot" content="ready"/);
    assert.match(kept, /SSR library song/);
    assert.match(kept, /SSR top album/);
    const signedOut = await snapshot("");
    assert.match(
        signedOut,
        /<meta name="rockit-snapshot" content="signed-out"/
    );
    assert.doesNotMatch(signedOut, /SSR library song/);
    assert.doesNotMatch(
        await snapshot("session_id=fixture-error"),
        /<meta name="rockit-snapshot"/
    );
    for (const [session, expected, absent] of [
        ["fixture", "Latest viewer download", "Other viewer download"],
        ["fixture-other", "Other viewer download", "Latest viewer download"],
        ["fixture-empty", "Últimas descargas", "Latest viewer download"],
    ]) {
        const latestResponse = await fetch(
            `http://127.0.0.1:${frontend}/playlist/latest-downloads`,
            {
                headers: { cookie: `session_id=${session}` },
                signal: AbortSignal.timeout(15000),
            }
        );
        assert.equal(latestResponse.status, 200);
        const latestHtml = await latestResponse.text();
        assert.match(latestHtml, new RegExp(expected));
        assert.doesNotMatch(latestHtml, new RegExp(absent));
    }
    const emptyLibraryResponse = await fetch(
        `http://127.0.0.1:${frontend}/library`,
        {
            headers: { cookie: "session_id=fixture-empty" },
            signal: AbortSignal.timeout(15000),
        }
    );
    assert.equal(emptyLibraryResponse.status, 200);
    const emptyLibraryHtml = await emptyLibraryResponse.text();
    assert.doesNotMatch(emptyLibraryHtml, /SSR library song/);
    for (const route of [
        "/",
        "/library",
        "/settings",
        "/friends",
        "/downloader",
        "/stats/v2",
        "/playlist/liked",
    ]) {
        const guest = await fetch(`http://127.0.0.1:${frontend}${route}`, {
            redirect: "manual",
            signal: AbortSignal.timeout(15000),
        });
        assert.equal(
            guest.status,
            200,
            `Guest route ${route} must render without redirecting`
        );
        const markup = await guest.text();
        assert.doesNotMatch(markup, /SSR current song|SSR library song/);
        if (route !== "/") assert.match(markup, /Sign in to use your library/);
    }
    const login = await fetch(`http://127.0.0.1:${frontend}/login`);
    assert.equal(login.status, 200);
    const loginHtml = await login.text();
    assert.match(loginHtml, /<form/);
    assert.match(loginHtml, /id="login-username"/);
    assert.match(loginHtml, /id="login-password"/);
    assert.doesNotMatch(loginHtml, />LOG_IN<|>USERNAME<|>PASSWORD</);
    for (const theme of ["light", "system"]) {
        const themed = await fetch(`http://127.0.0.1:${frontend}/settings`, {
            headers: { cookie: `session_id=fixture-${theme}` },
            signal: AbortSignal.timeout(15000),
        });
        assert.equal(themed.status, 200);
        const markup = await themed.text();
        assert.match(markup, new RegExp(`data-theme="${theme}"`));
        assert.match(markup, /id="theme-select"/);
        assert.match(
            markup,
            new RegExp(`<option[^>]*value="${theme}"[^>]*selected`)
        );
    }
    console.log(
        JSON.stringify(
            {
                passed: true,
                translatedServerHtml: true,
                currentMediaInServerFooter: true,
                coreContentBeforeDiscovery: true,
                deduplicatedServerRequests: true,
                libraryFirstViewFromServer: true,
                nativeAuthForm: true,
                firstContentMs,
            },
            null,
            2
        )
    );
} finally {
    for (const server of servers.reverse()) server.kill("SIGTERM");
}
