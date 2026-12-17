import {
    expect,
    test,
    type APIRequestContext,
    type Locator,
    type Page,
} from "@playwright/test";
import { seedSync, syncMobileDevice } from "./syncSeed";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";

/** The like mutations the fixture's ``/sync/v1`` received: name, media, accepted. */
async function likeMutations(request: APIRequestContext) {
    const state = await (await request.get(backend + "/__fixture/sync")).json();
    return (
        state.mutations as Array<{
            name: string;
            args: { mediaPublicIds?: string[] };
            ok: boolean;
        }>
    )
        .filter((m) => m.name.startsWith("like."))
        .map((m) => [m.name, m.args.mediaPublicIds, m.ok]);
}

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

test("likes individual songs and whole albums through sync", async ({
    page,
    context,
    request,
}) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    await seedSync(request, {
        likes: [{ publicId: "song-1", addedAt: "2026-01-01T00:00:00Z" }],
    });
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
    await page
        .getByRole("button", { name: "Like all songs", exact: true })
        .click();
    await expect
        .poll(() => likeMutations(request))
        .toEqual([["like.add", ["song-1", "song-2"], true]]);

    await page.reload();
    await page.getByPlaceholder(/search.*library/i).fill("Playlist exclusive");
    await openMenu(
        page,
        page
            .getByRole("button", { name: "Playlist exclusive", exact: true })
            .first(),
        "Remove from liked"
    );
    await page
        .getByRole("button", { name: "Remove from liked", exact: true })
        .click();
    await expect
        .poll(() => likeMutations(request))
        .toEqual([
            ["like.add", ["song-1", "song-2"], true],
            ["like.remove", ["song-2"], true],
        ]);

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
