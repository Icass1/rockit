import { expect, test } from "@playwright/test";
import { getTheme } from "@rockit/theme";

const app = "http://127.0.0.1:13001",
    backend = "http://127.0.0.1:18899";
const dark = getTheme("dark");

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});
test("the installed shell uses the header color before React loads", async ({
    page,
}) => {
    await page.route("**/_expo/static/js/**/*.js", (route) => route.abort());
    await page.goto(app + "/library");
    await expect(
        page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')
    ).toHaveAttribute("content", "black-translucent");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
        "content",
        dark.background
    );
    const background = await page.evaluate(() => ({
        html: getComputedStyle(document.documentElement).backgroundColor,
        body: getComputedStyle(document.body).backgroundColor,
    }));
    expect(background).toEqual({
        html: "rgb(11, 11, 11)",
        body: "rgb(11, 11, 11)",
    });
});
test("the document keeps separate header and bottom inset colors after reload and rotation", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(app + "/library");

    const expectColors = async () => {
        await expect(page.getByTestId("navigation-settings")).toBeVisible();
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
            "content",
            dark.background
        );
        await expect
            .poll(() =>
                page.evaluate(() => {
                    const bar = document.querySelector(
                        '[data-testid="navigation-settings"]'
                    )!.parentElement!;
                    const body = getComputedStyle(document.body);
                    return {
                        bar: getComputedStyle(bar).backgroundColor,
                        html: getComputedStyle(document.documentElement)
                            .backgroundColor,
                        body: body.backgroundColor,
                        // CSSOM serializes the inset gradient differently in WebKit and Chromium.
                        bottomColor: /#1a1a1a\b|rgb\(26,\s*26,\s*26\)/i.test(
                            body.backgroundImage
                        ),
                    };
                })
            )
            .toEqual({
                bar: "rgb(26, 26, 26)",
                html: "rgb(11, 11, 11)",
                body: "rgb(11, 11, 11)",
                bottomColor: true,
            });
    };
    await expectColors();
    await page.reload();
    await page.setViewportSize({ width: 844, height: 390 });
    await expectColors();
});
