import { expect, test, type Locator, type Page } from "@playwright/test";

const desktop = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";

// Tall enough for the cards to be dragged without scrolling.
test.use({ viewport: { width: 1400, height: 1200 } });

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

test.afterEach(async ({ request }) => {
    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    expect(calls.unhandled).toEqual([]);
    expect(calls.protocolErrors).toEqual([]);
});

const card = (page: Page, name: string): Locator =>
    page.locator(".library-dnd-surface").filter({
        has: page.getByRole("link", { name, exact: name !== "Fixture Album" }),
    });

async function createFolder(page: Page, name: string): Promise<void> {
    await page.getByRole("button", { name: "New folder" }).click();
    const dialog = page.getByRole("dialog", { name: "New folder" });
    await dialog.getByRole("textbox", { name: "Folder name" }).fill(name);
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(card(page, name)).toBeVisible();
}

async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
    await from.scrollIntoViewIfNeeded();
    const start = (await from.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + 60);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2 + 20, start.y + 80);
    const end = (await to.boundingBox())!;
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
        steps: 8,
    });
    await expect(to).toHaveAttribute("data-library-drop-state", "active");
    await page.mouse.up();
}

test("folders sit with the other media in both views, at the same size", async ({
    page,
}) => {
    await page.goto(desktop + "/library");
    await createFolder(page, "Live");
    for (const view of ["Masonry view", "Grid view"]) {
        await expect(page.getByTitle(view)).toBeVisible();
        const folder = (await card(page, "Live")
            .locator(".play-collection")
            .boundingBox())!;
        const album = (await card(page, "Fixture Album")
            .locator(".play-collection")
            .boundingBox())!;
        expect(folder.width).toBeCloseTo(album.width, 0);
        expect(folder.height).toBeCloseTo(album.height, 0);
        await page.getByTitle(view).click();
    }
    // The view cycles between two choices: there is no folders view any more.
    await expect(page.getByTitle("Masonry view")).toBeVisible();
});

test("folders are listed only in All and in their own tab", async ({
    page,
}) => {
    const tab = (name: string): Locator =>
        page.getByRole("button", { name, exact: true });
    await page.goto(desktop + "/library");
    await expect(tab("Albums")).toBeVisible();
    // Tabs without anything in them are left out.
    for (const name of [
        "Folders",
        "Songs",
        "Videos",
        "Radio Stations",
        "Shared with you",
        "Offline",
    ])
        await expect(tab(name)).toHaveCount(0);

    await createFolder(page, "Live");
    await card(page, "Fixture Album").click({ button: "right" });
    await page.getByRole("button", { name: "Move to folder" }).hover();
    await page.getByRole("button", { name: "Live", exact: true }).click();
    await expect(card(page, "Fixture Album")).toHaveCount(0);

    // One button, next to the title of the section, plays what each tab lists.
    const play = page
        .locator("header")
        .getByRole("button", { name: /^Play( |$)/ });
    await expect(play).toHaveCount(1);
    // The album is still among the albums, without the folder it is in.
    await tab("Albums").click();
    await expect(card(page, "Fixture Album")).toBeVisible();
    await expect(card(page, "Live")).toHaveCount(0);

    await expect(page.getByText("Your Albums")).toHaveCount(0);
    await expect(play).toHaveCount(1);
    const idle = page.getByText("No media playing").filter({ visible: true });
    await expect(idle).toHaveCount(1);
    await play.click();
    await expect(idle).toHaveCount(0);

    await tab("Folders").click();
    await expect(
        page
            .locator("header")
            .getByRole("button", { name: /^(Play|Pause)( |$)/ })
    ).toHaveCount(1);
    await expect(card(page, "Live")).toBeVisible();
    await expect(card(page, "Fixture Album")).toHaveCount(0);

    // A folder opens with its contents, and going back returns to the tab.
    await card(page, "Live").getByRole("link", { name: "Live" }).click();
    await expect(page).toHaveURL(/\/folder\/folder-1$/);
    await expect(card(page, "Fixture Album")).toBeVisible();
    await expect(tab("Playlists")).toHaveCount(0);
    await page.goBack();
    await expect(card(page, "Live")).toBeVisible();
    await expect(card(page, "Fixture Album")).toHaveCount(0);
});

test("media and folders are dragged into folders and back out", async ({
    page,
}) => {
    await page.goto(desktop + "/library");
    await createFolder(page, "Live");
    await createFolder(page, "Acoustic");

    await drag(page, card(page, "Fixture Album"), card(page, "Acoustic"));
    await expect(card(page, "Fixture Album")).toHaveCount(0);
    await drag(page, card(page, "Acoustic"), card(page, "Live"));
    await expect(card(page, "Acoustic")).toHaveCount(0);

    await card(page, "Live").getByRole("link", { name: "Live" }).click();
    await expect(page).toHaveURL(/\/folder\/folder-1$/);
    await card(page, "Acoustic")
        .getByRole("link", { name: "Acoustic" })
        .click();
    await expect(page).toHaveURL(/\/folder\/folder-2$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Library/Live/Acoustic"
    );
    await expect(card(page, "Fixture Album")).toBeVisible();

    await page.reload();
    await expect(card(page, "Fixture Album")).toBeVisible();
    await drag(
        page,
        card(page, "Fixture Album"),
        page.locator('h1:visible [data-library-drop-folder="library"]')
    );
    await expect(card(page, "Fixture Album")).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/folder\/folder-1$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/library$/);
    await expect(card(page, "Fixture Album")).toBeVisible();
    await expect(card(page, "Acoustic")).toHaveCount(0);
});

test("the context menu moves, renames and deletes", async ({ page }) => {
    await page.goto(desktop + "/library");
    await createFolder(page, "Live");
    await expect(page.getByRole("combobox")).toHaveCount(0);

    await card(page, "Fixture Album").click({ button: "right" });
    await page.getByRole("button", { name: "Move to folder" }).hover();
    await page.getByRole("button", { name: "Live", exact: true }).click();
    await expect(card(page, "Fixture Album")).toHaveCount(0);

    const folder = card(page, "Live");
    await folder.click({ button: "right" });
    await expect(
        page.getByRole("button", { name: "Delete empty folder" })
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Rename folder" }).click();
    const dialog = page.getByRole("dialog", { name: "Rename folder" });
    await dialog.getByRole("textbox").fill("Concerts");
    await dialog.getByRole("button", { name: "Folder color 3" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(card(page, "Concerts")).toBeVisible();

    await page.goto(desktop + "/folder/folder-1");
    await card(page, "Fixture Album").click({ button: "right" });
    await page.getByRole("button", { name: "Move to folder" }).hover();
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Library", exact: true })
        .click();
    await expect(card(page, "Fixture Album")).toHaveCount(0);
    await page
        .getByRole("link", { name: "Library" })
        .locator("visible=true")
        .first()
        .click();
    await expect(page).toHaveURL(/\/library$/);

    await card(page, "Concerts").click({ button: "right" });
    await page.getByRole("button", { name: "Delete empty folder" }).click();
    await expect(card(page, "Concerts")).toHaveCount(0);
    await expect(card(page, "Fixture Album")).toBeVisible();
});
