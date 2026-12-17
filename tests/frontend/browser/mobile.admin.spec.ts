import { expect, test } from "@playwright/test";
import { syncMobileDevice } from "./syncSeed";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";
const cookie = {
    name: "session_id",
    value: "fixture",
    url: backend,
    httpOnly: true,
};

test.beforeEach(async ({ page, request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([cookie]);
    await syncMobileDevice(page);
});

test("administration stays inside the mobile shell and handles a requests deep link", async ({
    page,
    request,
    context,
}) => {
    const currentSession = await request.get(backend + "/user/session", {
        headers: { Cookie: "session_id=fixture" },
    });
    const session = await currentSession.json();
    const pending = {
        publicId: "request-1",
        mediaPublicId: "song-1",
        status: "PENDING",
        requestType: "TITLE",
        proposedValue: "Corrected title",
        dateAdded: "2026-10-12T10:00:00Z",
        userName: "fixture",
    };
    const fixtures = {
        "/user/session": { ...session, admin: true },
        "/admin/builds/android-history": {
            availability: "available",
            workflowUrl: "https://github.com/",
            downloadsEnabled: true,
            builds: [
                {
                    runId: 21,
                    number: 21,
                    branch: "main",
                    commit: "872dc1e",
                    status: "completed",
                    conclusion: "success",
                    createdAt: "2026-10-12T10:00:00Z",
                    url: "https://github.com/",
                    artifactUrl: "https://github.com/",
                    expiresAt: null,
                    expired: false,
                },
            ],
        },
        "/admin/requests": { requests: [pending], total: 1 },
        "/admin/requests/stats": {
            total: 1,
            pending: 1,
            accepted: 0,
            rejected: 0,
        },
        "/admin/requests/request-1/review": { ...pending, status: "ACCEPTED" },
    };

    for (const [path, body] of Object.entries(fixtures)) {
        const response = await request.post(backend + "/__fixture/fault", {
            data: { path, body },
        });
        expect(response.ok()).toBe(true);
    }

    await page.goto(mobile + "/settings");
    const pageCount = context.pages().length;
    await page.getByRole("link", { name: "Administration" }).click();
    await expect(page).toHaveURL(mobile + "/admin");
    await expect(page.getByText("Android #21")).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Download APK" })
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Home", exact: true })
    ).toBeVisible();
    expect(context.pages().length).toBe(pageCount);
    expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));

    await page.getByRole("tab", { name: "Requests" }).click();
    await expect(page).toHaveURL(mobile + "/admin?tab=requests");
    await expect(page.getByText(pending.proposedValue)).toBeVisible();

    await page.goto(mobile + "/admin?tab=requests");
    await expect(page.getByRole("tab", { name: "Requests" })).toHaveAttribute(
        "aria-selected",
        "true"
    );
    await expect(page.getByText(pending.proposedValue)).toBeVisible();
    const review = page.waitForRequest(
        (call) =>
            call.url().endsWith("/admin/requests/request-1/review") &&
            call.method() === "POST"
    );
    await page.getByRole("button", { name: "Accept", exact: true }).click();
    expect((await review).postDataJSON()).toEqual({
        status: "ACCEPTED",
        reviewComment: null,
    });
});

test("a regular user cannot open the mobile administration route", async ({
    page,
}) => {
    await page.goto(mobile + "/admin?tab=requests");
    await expect(page).toHaveURL(mobile + "/settings");
    await expect(
        page.getByRole("link", { name: "Administration" })
    ).toHaveCount(0);
});
