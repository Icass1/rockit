import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { circleFriends } from "../fixtures/socialCircle";

const web = "http://127.0.0.1:13000";
const mobile = "http://127.0.0.1:13001";
const api = "http://127.0.0.1:18899";
const output = ".test-build/rockit-screenshots";
const covers = ["june", "february", "may", "march", "october", "april"];

test.beforeEach(async ({ page, context, request }) => {
    await mkdir(output, { recursive: true });
    await request.post(api + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: api, httpOnly: true },
    ]);
    await page.setViewportSize({ width: 1440, height: 1100 });
});

test("capture Home desktop and mobile", async ({ page, request }) => {
    const home = await (await request.get(api + "/stats/home")).json();
    const song = home.songsByTimePlayed[0];
    const tracks = ["Blue Hour", "Afterglow", "Nocturne", "Sunroom", "Signal", "Silver Lines"].map(
        (name, i) => ({
            ...song,
            publicId: "demo-song-" + i,
            name,
            imageUrl: "/recap-covers/" + covers[i] + ".png",
            artists: song.artists.map((artist) => ({ ...artist, name: "Bruma" })),
        })
    );
    await request.post(api + "/__fixture/fault", {
        data: { path: "/stats/home", body: { ...home, songsByTimePlayed: tracks, randomSongsLastMonth: tracks, monthlyTop: tracks.slice(0, 3) } },
    });
    await request.post(api + "/__fixture/fault", {
        data: { path: "/recommendation/for-you", body: { songs: tracks, discover: [], discoverProvider: null, discoverStatus: "disabled" } },
    });
    await page.goto(web);
    const quick = page.getByRole("heading", { name: "Quick selections", exact: true });
    await expect(quick).toBeVisible();
    await expect(page.getByRole("heading", { name: "For you", exact: true })).toBeVisible();
    await quick.evaluate((heading) => heading.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: output + "/01-home-pc.png" });
    await page.setViewportSize({ width: 393, height: 1000 });
    await page.goto(mobile);
    await expect(page.getByText("Quick selections", { exact: true })).toBeVisible();
    await page.screenshot({ path: output + "/02-home-movil.png" });
});

test("capture Friends", async ({ page, request }) => {
    await request.post(api + "/__fixture/fault", {
        data: { path: "/friends", body: { friends: circleFriends.map((friend) => ({ ...friend, imageUrl: friend.imageUrl ? "/rockit.svg" : null })) } },
    });
    await request.post(api + "/__fixture/fault", {
        data: {
            path: "/friends/share/inbox",
            body: { items: ["Blue Hour", "Afterglow", "Nocturne"].map((mediaName, i) => ({
                publicId: "share-" + i,
                senderPublicId: "circle-alex",
                senderUsername: "Alex",
                recipientPublicId: "fixture",
                recipientUsername: "fixture",
                mediaPublicId: "demo-song-" + i,
                mediaName,
                mediaImageUrl: "/recap-covers/" + covers[i] + ".png",
                mediaType: i === 1 ? "album" : "song",
                seen: true,
                dateAdded: "2026-03-01T10:00:00Z",
            })) },
        },
    });
    await page.goto(web + "/friends");
    const circle = page.getByTestId("listening-circle");
    await circle.getByRole("button", { name: "View Alex's profile" }).focus();
    await expect(circle.getByTestId("listening-circle-preview")).toContainText("Alex");
    await expect(page.getByRole("link", { name: "Open", exact: true })).toBeVisible();
    await page.screenshot({ path: output + "/03-friends-pc.png" });
});

test("capture desktop lyrics", async ({ page, request }) => {
    const verses = ["Lights are moving through the street", "Hold the night a little longer", "Everything begins again", "Let the silence turn to sound", "And I can finally hear it"];
    await request.post(api + "/__fixture/fault", {
        data: {
            path: "/lyrics/song-1/correction-context",
            body: {
                provider: "Fixture", publicId: "fixture-lyrics", revision: null, offset: 0, syncStatus: "provider",
                lines: verses.map((text, i) => ({
                    text, timestamp_s: i * 4, end_timestamp_s: i * 4 + 3.9,
                    words: text.split(" ").map((word, j) => ({ text: j ? " " + word : word, timestamp_s: i * 4 + j * 0.45, end_timestamp_s: i * 4 + (j + 1) * 0.45 })),
                })),
            },
        },
    });
    await page.setViewportSize({ width: 1600, height: 950 });
    await page.goto(web + "/?media=song-1&t=9");
    const mode = page.getByRole("switch", { name: "Continuous highlight" });
    await expect(mode).toBeVisible();
    await mode.click();
    await page.screenshot({ path: output + "/04-letras-pc.png" });
});

test("capture the production streak indicator for each milestone", async ({ page, request }) => {
    const examples: string[] = [];
    for (const days of [60, 70, 90, 120, 180]) {
        await request.post(api + "/__fixture/fault", { data: { path: "/stats/streak", body: { currentStreak: days } } });
        await page.goto(web);
        const flame = page.getByTestId("streak-flame").first();
        await expect(flame).toBeVisible();
        const badge = flame.locator("..");
        await expect(badge).toContainText(String(days));
        await badge.screenshot({ path: output + "/racha-" + days + ".png", scale: "device" });
        let svg = await flame.locator("svg").evaluate((node) => node.outerHTML);
        const ids = [...svg.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
        for (const id of ids) svg = svg.replaceAll(id, id + "-" + days);
        examples.push("<figure>" + svg + "<figcaption>" + days + " días</figcaption></figure>");
    }
    await page.setViewportSize({ width: 1000, height: 330 });
    await page.setContent(
        '<meta charset="utf-8"><style>body{margin:0;padding:38px;background:#101014;color:#fff;font:500 17px system-ui}h1{font-size:24px;margin:0 0 30px}main{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}figure{margin:0;display:grid;justify-items:center;gap:12px;padding:12px;background:#19191f;border-radius:12px}svg{width:128px;height:128px}figcaption{white-space:nowrap}</style><h1>Rachas de Rockit!</h1><main>' + examples.join("") + "</main>"
    );
    await page.screenshot({ path: output + "/05-rachas-en-detalle.png" });
});
