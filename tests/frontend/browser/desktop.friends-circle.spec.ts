import { expect, test } from "@playwright/test";
import { listeningProfile } from "../fixtures/listeningProfile";
import { circleFriends } from "../fixtures/socialCircle";

const web = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";

test("Friends uses a fluid dashboard with moving orbits, a full directory and linked listening comparisons", async ({
    page,
    context,
    request,
}, info) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    const extras = Array.from({ length: 6 }, (_, i) => ({
        ...circleFriends[0],
        publicId: "circle-zed-" + i,
        username: "Zed " + i,
        isOnline: false,
        imageUrl: null,
        nowPlaying: null,
    }));
    await request.post(backend + "/__fixture/fault", {
        data: {
            path: "/friends",
            body: { friends: [...circleFriends, ...extras] },
        },
    });
    await request.post(backend + "/__fixture/fault", {
        data: { path: "/friends/circle-sam/level", body: listeningProfile },
    });
    await request.post(backend + "/__fixture/fault", {
        data: {
            path: "/friends/listen-together/invite",
            body: { status: "OK" },
        },
    });
    await page.setViewportSize({ width: 3440, height: 1200 });
    await page.goto(web + "/friends");
    const circle = page.getByTestId("listening-circle");
    const stage = circle.getByTestId("listening-circle-stage");
    const directory = page.locator("#social-circle");
    const sam = circle.getByRole("button", { name: "View Sam's profile" });
    await expect(stage.locator('[data-ring="0"]')).toHaveCount(6);
    await expect(stage.locator('[data-ring="1"]')).toHaveCount(4);
    await expect(directory).not.toHaveAttribute("open", "");
    await expect(
        circle.getByRole("button", { name: "Show all 12 friends" })
    ).toBeVisible();

    const left = (await circle.boundingBox())!.x;
    expect(left).toBeLessThan(400);
    const displaced = await sam.evaluate(
        (node) => getComputedStyle(node).offsetDistance
    );
    await expect
        .poll(() =>
            sam.evaluate((node) => getComputedStyle(node).offsetDistance)
        )
        .not.toBe(displaced);
    await expect(
        circle.getByRole("button", {
            name: "Pause or resume the listening circle",
        })
    ).toHaveCount(0);
    await expect(sam).not.toHaveAttribute("title", /.+/);

    const portrait = (await sam.locator("span").first().boundingBox())!;
    const target = (await sam.boundingBox())!;
    expect(target.width - portrait.width).toBeGreaterThanOrEqual(16);
    const preview = stage.getByTestId("listening-circle-preview");
    await expect
        .poll(async () => {
            const box = (await sam.boundingBox())!;
            await page.mouse.move(
                box.x + box.width / 2,
                box.y + box.height / 2
            );
            return (await preview.allTextContents()).join("");
        })
        .toContain("Sam");
    expect(
        await stage
            .locator("[data-ring]")
            .evaluateAll((nodes) =>
                nodes.every(
                    (node) =>
                        getComputedStyle(node).animationPlayState === "running"
                )
            )
    ).toBe(true);
    await page.mouse.move(0, 0);
    await sam.focus();
    await expect(preview).toContainText("Sam");
    expect(
        await sam.evaluate((node) => getComputedStyle(node).animationPlayState)
    ).toBe("running");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("listening-profile")).toBeVisible();
    await page.keyboard.press("Escape");

    const comparison = page.getByRole("region", {
        name: "Compare with your friends",
    });
    await expect(comparison.locator(".recharts-line-curve")).toHaveCount(2);
    const yearly = page.waitForRequest((call) =>
        call.url().includes("/listening?period=1y")
    );
    await comparison
        .getByRole("button", { name: "Last year", exact: true })
        .click();
    await yearly;
    await expect(comparison.getByText("Selected days · UTC")).toBeVisible();
    const plot = comparison.locator(".recharts-cartesian-grid");
    const box = await plot.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(
        comparison.getByTestId("friends-comparison-tooltip")
    ).toContainText("Alex");
    await expect(
        comparison.getByTestId("friends-comparison-tooltip")
    ).toContainText("You");
    await page.screenshot({
        path: info.outputPath("friends-desktop-comparison.png"),
    });

    await page.getByRole("button", { name: "Search Users" }).click();
    await expect(directory.locator("input")).toBeFocused();
    const invite = page.waitForRequest(
        (call) =>
            call.url().endsWith("/friends/listen-together/invite") &&
            call.method() === "POST"
    );
    await page
        .getByRole("button", { name: "Listen together · Sam", exact: false })
        .click();
    expect((await invite).postDataJSON()).toEqual({
        userPublicId: "circle-sam",
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(stage.locator("[data-ring]")).toHaveCount(6);
    expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(390);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect
        .poll(() =>
            sam.evaluate((node) => getComputedStyle(node).animationName)
        )
        .toBe("none");
});
