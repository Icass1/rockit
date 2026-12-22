import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Waits until an element stops moving: a sheet that slides in, or a virtualized
 * list that keeps adjusting its scroll offset after rendering more rows.
 */
export async function waitUntilSettled(
    page: Page,
    locator: Locator
): Promise<void> {
    await expect
        .poll(async () => {
            const before = await locator.boundingBox();
            await page.waitForTimeout(100);
            const after = await locator.boundingBox();
            return (
                !!before &&
                !!after &&
                before.x === after.x &&
                before.y === after.y
            );
        })
        .toBe(true);
}
