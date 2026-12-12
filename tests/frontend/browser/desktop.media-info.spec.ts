import { expect, test } from "@playwright/test";

const backend = process.env.MEDIA_INFO_BACKEND_URL ?? "http://127.0.0.1:18899";
const web = process.env.MEDIA_INFO_WEB_URL ?? "http://127.0.0.1:13000";
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ request }) => {
    await request.post(`${backend}/__fixture/reset`);
});

const specifications = {
    status: "ready",
    container: "mov,mp4,m4a,3gp,3g2,mj2",
    sizeBytes: 10485760,
    durationMs: 30000,
    bitrateBps: 5256000,
    audioStreams: [
        {
            codec: "aac",
            sampleRateHz: 44100,
            bitrateBps: 256000,
            channels: 2,
            channelLayout: "stereo",
            lossless: false,
        },
    ],
    videoStreams: [
        {
            codec: "h264",
            width: 1920,
            height: 1080,
            frameRate: 29.97003,
            bitrateBps: 5000000,
            pixelFormat: "yuv420p",
            colorSpace: "bt709",
        },
    ],
};

for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 900, height: 400 },
]) {
    test(`song and video information at ${viewport.width}x${viewport.height}`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        let inspections = 0;
        await page.route(`${backend}/media/*/info`, async (route) => {
            inspections++;
            await route.fulfill({
                json: {
                    ...specifications,
                    videoStreams: route.request().url().includes("video-1")
                        ? specifications.videoStreams
                        : [],
                },
            });
        });
        for (const id of ["song-1", "video-1"]) {
            await page.goto(`${web}/?media=${id}`);
            const options = page.locator(
                '#app-footer button[aria-label="More Options"]'
            );
            await expect(options).toBeVisible();
            const previous = inspections;
            await options.click();
            expect(inspections).toBe(previous);
            await page
                .getByRole("button", { name: "Media information", exact: true })
                .click();
            const dialog = page.getByRole("dialog", {
                name: "Media information",
                exact: true,
            });
            await expect(dialog).toBeVisible();
            await expect(
                dialog.getByText("44.1 kHz", { exact: true })
            ).toBeVisible();
            await expect(
                dialog.getByText("256 kbps", { exact: true })
            ).toBeVisible();
            await expect(
                dialog.getByText("Lossy", { exact: true })
            ).toBeVisible();
            if (id === "video-1") {
                await expect(
                    dialog.getByText("1920 × 1080", { exact: true })
                ).toBeVisible();
                await expect(
                    dialog.getByText("29.97 fps", { exact: true })
                ).toBeVisible();
            }
            expect(
                await dialog.evaluate(
                    (element) => element.scrollWidth <= element.clientWidth
                )
            ).toBe(true);
            const box = await dialog.boundingBox();
            expect(box!.y).toBeGreaterThanOrEqual(0);
            expect(box!.height).toBeLessThan(viewport.height);
            await page.keyboard.press("Escape");
            await expect(dialog).not.toBeVisible();
            expect(inspections).toBe(previous + 1);
        }
    });
}

test("failed inspection can be retried and unavailable files retain general metadata", async ({
    page,
}) => {
    let attempts = 0;
    await page.route(`${backend}/media/song-1/info`, async (route) => {
        attempts++;
        await route.fulfill({
            json: { status: attempts === 1 ? "error" : "unavailable" },
        });
    });
    await page.goto(`${web}/?media=song-1`);
    await page.locator('#app-footer button[aria-label="More Options"]').click();
    await page
        .getByRole("button", { name: "Media information", exact: true })
        .click();
    const dialog = page.getByRole("dialog", {
        name: "Media information",
        exact: true,
    });
    await expect(dialog.getByRole("alert")).toContainText(
        "Could not load media specifications"
    );
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(dialog).toContainText(
        "available after the media is downloaded to the server"
    );
    await expect(dialog).toContainText("Fixture Album");
    await dialog
        .getByRole("button", { name: "Close media information" })
        .click();
    await expect(dialog).not.toBeVisible();
});
