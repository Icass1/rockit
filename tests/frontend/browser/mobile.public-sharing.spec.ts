import { expect, test, type Page } from "@playwright/test";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";
const site = "https://rockit.rockhosting.org";
const session = {
    name: "session_id",
    value: "fixture",
    url: backend,
    httpOnly: true,
};

test.beforeEach(async ({ request }) => {
    await request.post(backend + "/__fixture/reset");
});

async function expectPlayerAt(page: Page, time: string) {
    const player = page.getByTestId("player-top-bar");
    await expect(player).toBeInViewport();
    await expect(page.getByText(time, { exact: true }).first()).toBeVisible();
    // Shared links are selected, never started, without a user gesture.
    await expect(
        page.getByRole("button", { name: "Pause", exact: true })
    ).toHaveCount(0);
}

test("shared links open the player paused at their timestamp and do not replay on back", async ({
    page,
    context,
}) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await context.addCookies([session]);
    await page.goto(`${mobile}/?media=song-2&t=12`);
    await expectPlayerAt(page, "0:12");
    await expect(
        page.getByText("Playlist exclusive", { exact: true }).first()
    ).toBeVisible();
    await expect(page).toHaveURL(`${mobile}/`);

    await page.getByTestId("navigation-library").click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByTestId("player-top-bar")).not.toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(`${mobile}/`);
    await page.waitForTimeout(1000);
    await expect(page.getByTestId("player-top-bar")).not.toBeInViewport();
    expect(errors).toEqual([]);
});

test("a shared link survives login", async ({ page }) => {
    await page.goto(`${mobile}/?media=song-2&t=12`);
    await page.getByTestId("login-username").fill("fixture");
    await page.getByTestId("login-password").fill("fixture-password");
    await page.getByTestId("login-submit").click();
    await expectPlayerAt(page, "0:12");
});

test("a shared link takes precedence over starting on the library", async ({
    page,
    context,
    request,
}) => {
    await request.post(backend + "/user/mobile-start-page", {
        data: { startInLibrary: true },
        headers: { cookie: "session_id=fixture" },
    });
    await context.addCookies([session]);
    await page.goto(`${mobile}/?media=song-2`);
    await expectPlayerAt(page, "0:00");
    await expect(page).toHaveURL(`${mobile}/`);
});

test("the player menu copies plain and timestamped links", async ({
    page,
    context,
    browserName,
}) => {
    test.skip(browserName !== "chromium", "Clipboard reads need Chromium");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await context.addCookies([session]);
    await page.goto(`${mobile}/?media=song-2&t=12`);
    await expectPlayerAt(page, "0:12");
    for (const [label, path] of [
        ["Copy link at current time", "/?media=song-2&t=12"],
        ["Copy link", "/?media=song-2"],
    ]) {
        await page
            .getByTestId("player-top-bar")
            .locator('[tabindex="0"]')
            .last()
            .click();
        await page.getByText(label, { exact: true }).click();
        await expect
            .poll(() => page.evaluate(() => navigator.clipboard.readText()))
            .toBe(site + path);
    }
});
