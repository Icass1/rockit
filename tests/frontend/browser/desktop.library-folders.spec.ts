import { expect, test } from "@playwright/test";

const desktop = "http://127.0.0.1:13000";
const backend = "http://127.0.0.1:18899";

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

test("folders, their media and the chosen view come back with the library", async ({
    page,
    request,
}) => {
    await page.goto(desktop + "/library");
    await page.getByTitle("Masonry view").click();
    await page.getByTitle("Grid view").click();
    await page.getByRole("button", { name: "New folder" }).click();
    await page.getByRole("textbox", { name: "Folder name" }).fill("Live");
    await page.getByRole("button", { name: "Create folder" }).click();
    const folder = page.getByRole("button", { name: "Live", exact: true });
    await expect(folder).toBeVisible();
    const mover = page.getByRole("combobox", { name: /Fixture Album/ });
    await mover.selectOption({ label: "Live" });
    await expect(mover).toHaveCount(0);

    await page.reload();
    await expect(page.getByTitle("Folders")).toBeVisible();
    await expect(mover).toHaveCount(0);
    await folder.click();
    await expect(mover).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Delete empty folder" })
    ).toHaveCount(0);

    await mover.selectOption({ label: "Library" });
    await expect(mover).toHaveCount(0);
    await page.getByRole("button", { name: "Delete empty folder" }).click();
    await expect(folder).toHaveCount(0);
    await expect(mover).toBeVisible();

    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    expect(calls.unhandled).toEqual([]);
    expect(calls.protocolErrors).toEqual([]);
});
