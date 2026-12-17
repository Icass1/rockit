import { expect, test, type Locator, type Page } from "@playwright/test";
import { syncMobileDevice } from "./syncSeed";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";

async function openMenu(page: Page, row: Locator, action: string) {
    await row.hover();
    await page.mouse.down();
    try {
        await expect(
            page.getByRole("button", { name: action, exact: true })
        ).toBeVisible();
    } finally {
        await page.mouse.up();
    }
}

test("likes individual songs and applies album likes across download states", async ({
    page,
    context,
    request,
}) => {
    await request.post(backend + "/__fixture/reset");
    for (const [path, body] of Object.entries({
        "/media/collection/album-1/song-ids": { songIds: ["song-1", "song-2"] },
        "/user/liked-media": { media: ["song-1"] },
        "/user/like/media": {},
        "/user/like/media/song-1": {},
    })) {
        await request.post(backend + "/__fixture/fault", {
            data: { path, body },
        });
    }
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    await syncMobileDevice(page);
    await page.goto(mobile + "/library");
    await openMenu(
        page,
        page
            .getByRole("button", { name: "Fixture Album", exact: true })
            .first(),
        "Like all songs"
    );
    await expect(
        page.getByRole("button", { name: "Unlike all songs", exact: true })
    ).toBeVisible();
    const like = page.waitForRequest(
        (call) =>
            call.url().endsWith("/user/like/media") && call.method() === "POST"
    );
    await page
        .getByRole("button", { name: "Like all songs", exact: true })
        .click();
    expect((await like).postDataJSON()).toEqual({ publicIds: ["song-2"] });

    await page.reload();
    await page.getByPlaceholder(/search.*library/i).fill("Playlist exclusive");
    await openMenu(
        page,
        page
            .getByRole("button", { name: "Playlist exclusive", exact: true })
            .first(),
        "Like"
    );
    const single = page.waitForRequest(
        (call) =>
            call.url().endsWith("/user/like/media") && call.method() === "POST"
    );
    await page.getByRole("button", { name: "Like", exact: true }).click();
    expect((await single).postDataJSON()).toEqual({ publicIds: ["song-2"] });
    await expect(
        page.getByRole("button", { name: "Remove from liked", exact: true })
    ).toBeVisible();

    await page.reload();
    await page.getByPlaceholder(/search.*library/i).fill("Playlist exclusive");
    await page
        .getByRole("button", { name: "Playlist exclusive", exact: true })
        .first()
        .click();
    await expect(
        page.getByRole("button", { name: "Pause", exact: true }).first()
    ).toBeVisible();
    await page
        .getByRole("button", { name: "Playlist exclusive", exact: true })
        .last()
        .click();
    await page.getByText("Queue", { exact: true }).last().click();
    await expect(page.getByText("1 Songs", { exact: true })).toBeVisible();
    await page
        .getByRole("button", { name: /more options/i })
        .last()
        .tap();
    await expect(
        page.getByRole("button", { name: "Remove from queue", exact: true })
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Like", exact: true }).last()
    ).toBeVisible();
});
