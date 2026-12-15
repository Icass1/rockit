import { expect, test } from "@playwright/test";

const desktop = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";

// Use the native PiP viewport instead of copying the opener's emulated viewport.
test.use({ viewport: null });

test("the real PiP window keeps playback controls at its minimum size", async ({
    page,
    context,
    request,
}, info) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    await page.goto(desktop + "/library");
    await expect(
        page.getByRole("button", { name: "Open miniplayer", exact: true })
    ).toBeVisible();
    await page
        .getByPlaceholder("Search in Library")
        .filter({ visible: true })
        .fill("Playlist exclusive");
    await page.getByText("Playlist exclusive", { exact: true }).first().click();

    const opened = context.waitForEvent("page");
    await page
        .getByRole("button", { name: "Open miniplayer", exact: true })
        .click();
    const pip = await opened;
    const root = pip.locator("[data-pip-layout]");
    await expect(root).toBeVisible();

    await pip.evaluate(() => window.resizeTo(248, 90));
    await expect(root).toHaveAttribute("data-pip-layout", "mini");
    await expect(
        pip.getByText("Playlist exclusive", { exact: true })
    ).toBeVisible();
    await expect(
        pip.getByText("Fixture Ensemble", { exact: true })
    ).toBeVisible();
    await expect(pip.locator(".pip-thumbnail")).toBeVisible();
    const pause = pip.getByRole("button", { name: "Pause", exact: true });
    const next = pip.getByRole("button", { name: "Next", exact: true });
    await expect(pause).toBeInViewport({ ratio: 1 });
    await expect(next).toBeInViewport({ ratio: 1 });
    await expect(pip.getByRole("button")).toHaveCount(2);
    await pip.screenshot({ path: info.outputPath("pip-minimum.png") });

    await pause.click();
    await expect(
        pip.getByRole("button", { name: "Play", exact: true })
    ).toBeVisible();
    await pip.evaluate(() => window.resizeTo(360, 460));
    await expect(root).toHaveAttribute("data-pip-layout", "sidebar");
    await expect(pip.locator(".pip-progress-bar")).toBeVisible();
    await pip.close();
    await expect(
        page.getByRole("button", { name: "Open miniplayer", exact: true })
    ).toBeVisible();
});
