import { expect, test } from "@playwright/test";
import { waitUntilSettled } from "./layoutFlow";
import { syncMobileDevice } from "./syncSeed";

const backend = "http://127.0.0.1:18899";
const mobile = "http://127.0.0.1:13001";

test.use({ serviceWorkers: "block" });

test("notification rows fit a narrow screen and mark all pages as read", async ({
    page,
    context,
    request,
}, info) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
    await syncMobileDevice(page);
    const events = [
        {
            eventKey: "APPLICATION_MESSAGE",
            vocabularyKey: "NOTIFICATION_ADMIN_REQUEST_CREATED",
            replacements: [],
            destination: { path: "/admin" },
        },
        {
            eventKey: "DOWNLOAD_COMPLETED",
            vocabularyKey: "NOTIFICATION_DOWNLOAD_COMPLETED",
            replacements: [{ key: "TITLE", value: "Future Nostalgia" }],
            destination: { path: "/downloader" },
        },
        {
            eventKey: "FRIEND_REQUEST",
            vocabularyKey: "NOTIFICATION_FRIEND_REQUEST",
            replacements: [],
            destination: { path: "/friends" },
        },
        {
            eventKey: "IMPORT_COMPLETED",
            vocabularyKey: "NOTIFICATION_IMPORT_COMPLETED",
            replacements: [{ key: "TITLE", value: "Late Night Mix" }],
            destination: null,
        },
    ];
    const items = Array.from({ length: 25 }, (_, index) => ({
        ...events[index % events.length],
        publicId: `notification-${index}`,
        dateAdded: new Date(Date.now() - index * 36e5).toISOString(),
        readAt: null as string | null,
    }));
    let markAllCalls = 0;
    await page.route(/\/notifications(?:\?|$|\/)/, async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== backend) return route.fallback();
        if (url.pathname === "/notifications/read-all") {
            markAllCalls++;
            for (const item of items) item.readAt = new Date().toISOString();
            return route.fulfill({ json: { status: "OK" } });
        }
        if (url.pathname === "/notifications/notification-0/read") {
            const item = items[0];
            item.readAt = new Date().toISOString();
            return route.fulfill({ json: item });
        }
        if (url.pathname === "/notifications/notification-1/destination") {
            return route.fulfill({
                json: { url: "/downloader", newTab: false },
            });
        }
        if (url.pathname === "/notifications/notification-1/read") {
            return route.fulfill({ json: items[1] });
        }
        if (url.pathname === "/notifications") {
            const unread = items.filter((item) => !item.readAt);
            const filtered =
                url.searchParams.get("unread_only") === "true" ? unread : items;
            const offset = Number(url.searchParams.get("offset") ?? 0);
            const limit = Number(url.searchParams.get("limit") ?? 20);
            return route.fulfill({
                json: {
                    items: filtered.slice(offset, offset + limit),
                    unreadCount: unread.length,
                    totalCount: filtered.length,
                },
            });
        }
        return route.fallback();
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(mobile + "/");
    await page
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
    const announcement = "A new suggestion is waiting for admin review.";
    const first = page
        .getByRole("button", { name: new RegExp(`^Open · ${announcement}`) })
        .first();
    const markRead = page
        .getByRole("button", {
            name: new RegExp(`^Mark read · ${announcement}`),
        })
        .first();
    await expect(first).toBeVisible();
    await expect(markRead).toBeVisible();
    // Measure once the sheet has finished sliding up.
    await waitUntilSettled(page, first);
    const row = (await first.boundingBox())!;
    const check = (await markRead.boundingBox())!;
    expect(check.x).toBeGreaterThan(row.x);
    expect(check.y).toBeGreaterThanOrEqual(row.y);
    expect(check.y + check.height).toBeLessThanOrEqual(row.y + row.height + 1);
    expect(row.height).toBeLessThan(110);
    await page.screenshot({ path: info.outputPath("notifications.png") });

    await page.setViewportSize({ width: 320, height: 700 });
    const markAll = page.getByRole("button", { name: "Mark all as read" });
    await expect(markAll).toBeVisible();
    expect((await markAll.boundingBox())!.width).toBeLessThan(320);
    await markRead.click();
    await expect
        .poll(() => items.filter((item) => !item.readAt).length)
        .toBe(24);
    await markAll.click();
    await expect(
        page.getByText("No unread notifications", { exact: true })
    ).toBeVisible();
    expect(markAllCalls).toBe(1);
    expect(items.every((item) => item.readAt)).toBe(true);
    await page.screenshot({ path: info.outputPath("notifications-read.png") });

    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(first).toBeVisible();
    await expect(markRead).toHaveCount(0);
    await page.getByRole("button", { name: "Close notifications" }).click();
    await expect(
        page.getByRole("button", { name: "Close notifications" })
    ).toHaveCount(0);
    await page
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
    await page.getByRole("button", { name: "All", exact: true }).click();
    await page
        .getByRole("button", {
            name: /^Open · Download completed: Future Nostalgia/,
        })
        .first()
        .click();
    await expect(page).toHaveURL(/\/downloader$/);
});
