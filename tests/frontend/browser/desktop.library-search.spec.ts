import { expect, test, type Locator, type Page } from "@playwright/test";

const desktop = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";
const searchPath = "/user/library/medias/search";

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

const top = async (locator: Locator): Promise<number> =>
    (await locator.boundingBox())!.y;
const more = (page: Page): Locator =>
    page.getByRole("region", { name: "More from your albums and playlists" });
const cards = (page: Page, name: string): Locator =>
    page
        .locator(".library-dnd-surface")
        .filter({ has: page.getByText(name, { exact: true }) });
const tab = (page: Page, name: string): Locator =>
    page.getByRole("button", { name, exact: true });
const share = {
    publicId: "share-1",
    senderPublicId: "friend-1",
    senderUsername: "Fixture Friend",
    recipientPublicId: "fixture-user",
    recipientUsername: "fixture",
    mediaPublicId: "album-1",
    mediaName: "Fixture Album",
    mediaType: "album",
    seen: false,
    dateAdded: "2026-01-01T00:00:00Z",
};
/** The card among the results of the request. */
const found = (page: Page, name: string): Locator =>
    more(page).locator(cards(page, name));

for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
]) {
    test(`the options belong to "Your music" at ${viewport.width}px`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        await page.goto(desktop + "/library");
        const featured = page.getByRole("heading", { name: "Featured Lists" });
        const music = page.getByRole("heading", { name: "Your music" });
        const search = page.getByPlaceholder("Search in Library");
        await expect(music).toBeVisible();
        await expect(search).toHaveCount(1);
        expect(await top(featured)).toBeLessThan(await top(music));
        for (const control of [
            search,
            page.getByTitle("New folder"),
            page.getByRole("button", { name: "All", exact: true }),
        ])
            expect(await top(control)).toBeGreaterThan((await top(music)) - 10);
        // Typing must not move the field away.
        const before = await top(search);
        await search.fill("Playlist");
        await expect(cards(page, "Playlist only")).toBeVisible();
        expect(await top(search)).toBeCloseTo(before, 0);
        expect(
            await page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth
            )
        ).toBe(true);
    });
}

test("instant matches come first and the request adds any media", async ({
    page,
    request,
}) => {
    await request.post(backend + "/__fixture/fault", {
        data: { path: searchPath, status: 503 },
    });
    await page.goto(desktop + "/library");
    await page.getByPlaceholder("Search in Library").fill("Playlist");
    // The library itself answers even when the request fails.
    await expect(cards(page, "Playlist only")).toBeVisible();
    await expect(more(page).getByRole("status")).toContainText(
        "Could not search inside collections"
    );

    await request.post(backend + "/__fixture/fault", {
        data: { path: searchPath },
    });
    await more(page).getByRole("button", { name: "Retry" }).click();
    await expect(found(page, "Playlist exclusive")).toBeVisible();
    await expect(found(page, "Playlist concert")).toBeVisible();
    // What is listed above is not repeated below.
    await expect(cards(page, "Playlist only")).toHaveCount(1);
    expect(await top(cards(page, "Playlist only"))).toBeLessThan(
        await top(more(page))
    );

    // A tab limits the request to its type.
    await page.getByPlaceholder("Search in Library").fill("Fixture");
    await expect(found(page, "Fixture track 001")).toBeVisible();
    await page.getByRole("button", { name: "Albums", exact: true }).click();
    await expect(more(page).getByText("Fixture track 001")).toHaveCount(0);
});

test("the shared tab lists any media friends sent", async ({
    page,
    request,
}) => {
    const path = "/friends/share/inbox/medias";
    await request.post(backend + "/__fixture/fault", {
        data: { path, status: 503 },
    });
    await request.post(backend + "/__fixture/fault", {
        data: { path: "/friends/share/inbox", body: { items: [share] } },
    });
    await page.goto(desktop + "/library");
    await page
        .getByRole("button", { name: "Shared with you", exact: true })
        .click();
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await request.post(backend + "/__fixture/fault", { data: { path } });
    await retry.click();
    const link = (href: string): Locator =>
        page.locator(`.library-dnd-surface a[href="${href}"]`);
    await expect(cards(page, "Playlist concert")).toBeVisible();
    await expect(cards(page, "Playlist exclusive")).toBeVisible();
    await expect(link("/album/album-1")).toBeVisible();
    await expect(link("/artist/artist-1")).toBeVisible();
    // The instant search works here as well.
    await page.getByPlaceholder("Search in Library").fill("concert");
    await expect(cards(page, "Playlist concert")).toBeVisible();
    await expect(link("/album/album-1")).toHaveCount(0);

    // Once there is nothing shared the tab goes away, also when it was open.
    await page.getByPlaceholder("Search in Library").fill("");
    await request.post(backend + "/__fixture/fault", {
        data: { path: "/friends/share/inbox", body: { items: [] } },
    });
    await page.reload();
    await expect(tab(page, "Albums")).toBeVisible();
    await expect(tab(page, "Shared with you")).toHaveCount(0);
    await expect(cards(page, "Playlist only")).toBeVisible();
});
