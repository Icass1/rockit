import { expect, test, type APIRequestContext } from "@playwright/test";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";
const homeRequests = /\/stats\/home|\/recommendation\/for-you|\/charts/;

test.beforeEach(async ({ context, request }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

async function calledPaths(request: APIRequestContext): Promise<string[]> {
    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    return calls.calls.map((call: { path: string }) => call.path);
}

test("back returns to the page an album was opened from", async ({ page }) => {
    await page.goto(mobile + "/");
    await page.getByTestId("navigation-library").click();
    await expect(page).toHaveURL(/\/library$/);
    await page
        .getByRole("button", { name: "Fixture Album", exact: true })
        .first()
        .click();
    await expect(page).toHaveURL(/\/album\/album-1$/);

    await page.goBack();

    await expect(page).toHaveURL(/\/library$/);
    await expect(
        page.getByRole("button", { name: "Fixture Album", exact: true }).first()
    ).toBeVisible();
});

test("in-app back returns to the previous page instead of home", async ({
    page,
}) => {
    await page.goto(mobile + "/library");
    await page.getByTestId("navigation-settings").click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByText("Storage Browser", { exact: true }).click();
    await expect(page).toHaveURL(/\/storage$/);

    await page
        .getByRole("button", { name: "Return back home", exact: true })
        .click();

    await expect(page).toHaveURL(/\/settings$/);
});

test("the start page setting opens the app on the library without loading home", async ({
    page,
    request,
}) => {
    await page.goto(mobile + "/");
    await page.getByTestId("navigation-settings").click();
    await expect(page).toHaveURL(/\/settings$/);
    const startInLibrary = page.getByRole("switch", {
        name: "Open the app on the library",
    });
    await expect(startInLibrary).not.toBeChecked();
    const saved = page.waitForRequest((call) =>
        call.url().endsWith("/user/mobile-start-page")
    );
    await startInLibrary.click();
    expect((await saved).postDataJSON()).toEqual({ startInLibrary: true });
    await expect(startInLibrary).toBeChecked();

    await request.post(backend + "/__fixture/reset");
    await request.post(backend + "/user/mobile-start-page", {
        data: { startInLibrary: true },
        headers: { cookie: "session_id=fixture" },
    });
    await page.goto(mobile + "/");

    await expect(page).toHaveURL(/\/library$/);
    await expect(
        page.getByRole("button", { name: "Fixture Album", exact: true }).first()
    ).toBeVisible();
    const paths = await calledPaths(request);
    expect(paths.filter((path) => homeRequests.test(path))).toEqual([]);
    expect(paths.filter((path) => path === "/user/session")).toHaveLength(1);

    await page.getByTestId("navigation-index").click();
    await expect(page).toHaveURL(`${mobile}/`);
    await expect
        .poll(async () =>
            (await calledPaths(request)).some((path) => homeRequests.test(path))
        )
        .toBe(true);

    await page.goto(mobile + "/album/album-1");
    await expect(page).toHaveURL(/\/album\/album-1$/);
});
