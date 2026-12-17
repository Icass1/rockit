import { expect, test } from "@playwright/test";
import { rowOf, seedSync, syncMobileDevice, syncRows } from "./syncSeed";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";

test.beforeEach(async ({ context, request }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

test.afterEach(async ({ request }) => {
    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    expect(calls.protocolErrors).toEqual([]);
});

test("a synced device opens library, playlist and album deep links from its copy", async ({
    page,
}) => {
    await syncMobileDevice(page);
    await page.goto(mobile + "/library");
    await expect(page).toHaveURL(mobile + "/library");
    await expect(
        page.getByRole("button", { name: "Fixture Album", exact: true })
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Playlist only", exact: true })
    ).toBeVisible();
    await page.goto(mobile + "/playlist/playlist-1");
    await expect(
        page.getByRole("button", { name: "Playlist exclusive", exact: true })
    ).toBeVisible();
    await page.goto(mobile + "/album/album-1");
    await expect(
        page.getByRole("button", {
            name: "Canción de prueba — Snow",
            exact: true,
        })
    ).toBeVisible();
});

test("rows seeded while the app is open reach the library without a reload", async ({
    page,
    request,
}) => {
    await syncMobileDevice(page);
    await page.goto(mobile + "/library");
    const album = page.getByRole("button", {
        name: "Fixture Album",
        exact: true,
    });
    await expect(album).toBeVisible();
    const albumRow = rowOf((await syncRows(request)).collections, "album-1");
    await seedSync(request, {
        collections: [
            {
                ...albumRow,
                publicId: "album-live",
                summary: {
                    ...albumRow.summary,
                    publicId: "album-live",
                    name: "Arrived live",
                },
            },
        ],
        library: [
            {
                publicId: "album-live",
                type: "album",
                addedAt: "2026-02-01T00:00:00Z",
            },
        ],
        remove: [{ table: "library", key: "album-1" }],
    });
    await expect(
        page.getByRole("button", { name: "Arrived live", exact: true })
    ).toBeVisible();
    await expect(album).toHaveCount(0);
});

test("adding a song to the library is a library.add mutation the server confirms", async ({
    page,
    request,
}) => {
    await syncMobileDevice(page);
    await page.goto(mobile + "/album/album-1");
    const name = "Canción de prueba — Snow";
    await page
        .getByRole("button", { name, exact: true })
        .first()
        .click({ delay: 650 });
    await page.getByText("Add to library", { exact: true }).click();
    await expect
        .poll(async () =>
            (
                await (await request.get(backend + "/__fixture/sync")).json()
            ).mutations.map((m: { name: string; ok: boolean }) => [
                m.name,
                m.ok,
            ])
        )
        .toEqual([["library.add", true]]);
    await page.goto(mobile + "/library");
    await expect(
        page
            .getByTestId("library-scroll")
            .getByRole("button", { name, exact: true })
    ).toBeVisible();
});

test.fail(
    "a device without a copy keeps its deep link through the first sync",
    async ({ page }) => {
        // Known bug: the bootstrap gate unmounts the router while the first
        // sync runs, so the app comes back on Home. Remove ``fail`` once the
        // gate keeps the route.
        await page.goto(mobile + "/library");
        await expect(
            page.getByRole("button", { name: "Fixture Album", exact: true })
        ).toBeVisible({ timeout: 15000 });
        await expect(page).toHaveURL(mobile + "/library");
    }
);
