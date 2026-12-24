import { expect, test } from "@playwright/test";

const mobile = "http://127.0.0.1:13001";
const backend = "http://127.0.0.1:18899";

test.beforeEach(async ({ request, context }) => {
    await request.post(backend + "/__fixture/reset");
    await context.addCookies([
        { name: "session_id", value: "fixture", url: backend, httpOnly: true },
    ]);
});

test("folders and the chosen view come back with the library", async ({
    page,
    request,
}) => {
    await page.goto(mobile + "/library");
    await page.getByRole("button", { name: "Folders", exact: true }).click();
    await page.getByRole("button", { name: "New folder" }).click();
    await page.getByPlaceholder("Folder name").fill("Live");
    await page.getByText("Create folder", { exact: true }).click();
    const folder = page.getByText("Live", { exact: true });
    await expect(folder).toBeVisible();
    await page.getByRole("button", { name: "Move to folder" }).first().click();
    await page.getByText("Live", { exact: true }).last().click();
    await expect(
        page.getByRole("button", { name: "Move to folder" })
    ).toHaveCount(1);

    await page.reload();
    await expect(folder).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Move to folder" })
    ).toHaveCount(1);
    await folder.click();
    await expect(
        page.getByRole("button", { name: "Move to folder" })
    ).toHaveCount(1);

    const calls = await (
        await request.get(backend + "/__fixture/calls")
    ).json();
    expect(calls.unhandled).toEqual([]);
    expect(calls.protocolErrors).toEqual([]);
});
