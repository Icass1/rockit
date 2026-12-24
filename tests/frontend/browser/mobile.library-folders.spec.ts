import { expect, test } from "@playwright/test";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

test("folders sit with the other media and open on their own page", async ({
    page,
    request,
}) => {
    await page.goto(mobile + "/library");
    await page.getByRole("button", { name: "Grid view" }).click();
    await page.getByRole("button", { name: "New folder" }).click();
    await page.getByPlaceholder("Folder name").fill("Live");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const items = page.getByTestId("library-grid-item");
    const folder = page
        .getByRole("button", { name: "Live", exact: true })
        .locator("visible=true");
    const album = items.filter({ hasText: "Fixture Album" });
    await expect(items).toHaveCount(3);
    await expect(folder).toBeVisible();
    expect(
        (await items.filter({ hasText: "Live" }).boundingBox())!.width
    ).toBeCloseTo((await album.boundingBox())!.width, 0);

    const box = (await album.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 30);
    await page.mouse.down();
    await expect(
        page.getByRole("button", { name: "Move to folder" })
    ).toBeVisible();
    await page.mouse.up();
    await page.getByRole("button", { name: "Move to folder" }).click();
    await page
        .getByRole("button", { name: "Live", exact: true })
        .last()
        .click();
    await expect(items).toHaveCount(2);

    await page.reload();
    await expect(items).toHaveCount(2);
    await folder.first().click();
    await expect(page).toHaveURL(/\/folder\/folder-1$/);
    await expect(album.locator("visible=true")).toHaveCount(1);
    await page.reload();
    await expect(album.locator("visible=true")).toHaveCount(1);

    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    expect(calls.unhandled).toEqual([]);
    expect(calls.protocolErrors).toEqual([]);
});
