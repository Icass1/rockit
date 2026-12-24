import { expect, test, type Locator, type Page } from "@playwright/test";

const desktop = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";

const addedAt = "2026-01-01T00:00:00Z";
const artist = {
    type: "artist",
    provider: "Fixture",
    publicId: "artist-1",
    url: "/artist/artist-1",
    providerUrl: "",
    name: "Fixture Artist",
    imageUrl: "",
    dominantColor: "",
};
const ratios = { Wide: 2.35, Classic: 4 / 3, Portrait: 9 / 16 };

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    const response = await request.post(backend + "/__fixture/fault", {
        data: {
            path: "/user/library/medias",
            body: {
                albums: Array.from({ length: 90 }, (_, index) => ({
                    addedAt,
                    item: {
                        type: "album",
                        genre: null,
                        provider: "Fixture",
                        publicId: `album-${index}`,
                        url: `/album/album-${index}`,
                        providerUrl: "",
                        name: `Album ${index}`,
                        artists: [artist],
                        releaseDate: "2026-01-01",
                        imageUrl: "",
                        dominantColor: "",
                        undownloadedCount: 0,
                    },
                })),
                playlists: [],
                songs: [],
                videos: Object.entries(ratios).map(([name, aspectRatio]) => ({
                    addedAt,
                    item: {
                        type: "video",
                        genre: null,
                        provider: "Fixture",
                        publicId: `video-${name}`,
                        providerUrl: "",
                        name,
                        artists: [artist],
                        downloaded: true,
                        duration_ms: 30000,
                        imageUrl: "",
                        dominantColor: "",
                        audioUrl: null,
                        videoUrl: null,
                        loudness: null,
                        aspectRatio,
                    },
                })),
                stations: [],
                shared: [],
            },
        },
    });
    expect(response.ok()).toBe(true);
});

const card = (page: Page, name: string): Locator =>
    page
        .locator(".library-dnd-surface")
        .filter({ has: page.getByText(name, { exact: true }) });

async function openLibrary(
    page: Page,
    view: "masonry" | "grid"
): Promise<Locator> {
    await page.request.post(backend + "/__fixture/fault", {
        data: {
            path: "/user/library/organization",
            body: {
                view,
                sort: "default",
                filter: "all",
                folders: [],
                locations: {},
            },
        },
    });
    await page.goto(desktop + "/library");
    const items = page.locator(`.${view === "grid" ? "library" : view}-grid`);
    await expect(items.getByText("Album 29")).toBeAttached();
    return items;
}

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Every column is within its limits and the last one reaches the end of the row. */
async function expectFilledWidth(
    container: Locator,
    limits: { min: number; max: number }
): Promise<void> {
    const layout = await container.evaluate((element) => {
        const style = getComputedStyle(element);
        const bounds = element.getBoundingClientRect();
        const items = [...element.children].map((child) =>
            child.getBoundingClientRect()
        );
        return {
            left: bounds.left + parseFloat(style.paddingLeft),
            right: bounds.right - parseFloat(style.paddingRight),
            items: items.map(({ left, right, width }) => ({
                left,
                right,
                width,
            })),
        };
    });
    expect(Math.min(...layout.items.map((item) => item.left))).toBeCloseTo(
        layout.left,
        0
    );
    expect(Math.max(...layout.items.map((item) => item.right))).toBeCloseTo(
        layout.right,
        0
    );
    for (const { width } of layout.items) {
        expect(width).toBeGreaterThanOrEqual(limits.min - 1);
        expect(width).toBeLessThanOrEqual(limits.max);
    }
}

for (const viewport of [
    { width: 1920, height: 1080, min: 200, max: 310 },
    { width: 1366, height: 768, min: 200, max: 310 },
    { width: 1000, height: 800, min: 200, max: 310 },
    { width: 700, height: 800, min: 160, max: 250 },
    { width: 390, height: 844, min: 130, max: 250 },
]) {
    test(`library cards fill a ${viewport.width}px window`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        await expectFilledWidth(await openLibrary(page, "masonry"), viewport);
        await expectFilledWidth(await openLibrary(page, "grid"), viewport);
    });
}

test("videos keep their aspect ratio and are centered in the grid", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLibrary(page, "grid");
    const album = await box(card(page, "Album 0"));
    for (const [name, ratio] of Object.entries(ratios)) {
        const video = await box(card(page, name));
        const art = await box(card(page, name).locator(".play-collection"));
        expect(art.width / art.height).toBeCloseTo(ratio, 1);
        // Never taller than a square cover, and centered in both directions.
        expect(art.height).toBeLessThanOrEqual(album.width + 1);
        expect(art.x + art.width / 2).toBeCloseTo(video.x + video.width / 2, 0);
        // All three are in the first rows, next to square covers.
        const row = await page.locator(".library-grid > *").evaluateAll(
            (items, middle) => {
                const bounds = items
                    .map((item) => item.getBoundingClientRect())
                    .filter(
                        ({ top, bottom }) => top < middle && bottom > middle
                    );
                return {
                    top: Math.min(...bounds.map(({ top }) => top)),
                    bottom: Math.max(...bounds.map(({ bottom }) => bottom)),
                };
            },
            video.y + video.height / 2
        );
        expect(video.y + video.height / 2).toBeCloseTo(
            (row.top + row.bottom) / 2,
            0
        );
    }
});
