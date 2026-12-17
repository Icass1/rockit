import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type {
    SyncCollectionRow,
    SyncLibraryRow,
} from "../../../packages/shared/src/dto/index";
import type { FixtureMediaRow } from "../fixtures/syncCatalogRows";
import type { FixtureSyncSeed } from "../fixtures/syncFixture";

const backend = "http://127.0.0.1:18899";
const mobile = "http://127.0.0.1:13001";
/** The fixture user's IndexedDB copy (``syncStorageName``). */
const SYNC_DATABASE = "rockit-sync-fixture-user";

/** The rows the fixture's ``/sync/v1`` holds, by table. */
export interface FixtureSyncRows {
    library: SyncLibraryRow[];
    collections: SyncCollectionRow[];
    /** Whole songs, videos and stations, as seeded. */
    media: FixtureMediaRow[];
}

/** Read the fixture's synced rows, to build a seed from the defaults. */
export async function syncRows(
    request: APIRequestContext
): Promise<FixtureSyncRows> {
    const state = await (await request.get(backend + "/__fixture/sync")).json();
    return state.tables as FixtureSyncRows;
}

/**
 * Seed the rows the library, playlist and album screens read. Library rows are
 * the user's; collection and media rows join the catalog the library reaches.
 */
export async function seedSync(
    request: APIRequestContext,
    seed: FixtureSyncSeed
): Promise<void> {
    const response = await request.post(backend + "/__fixture/sync", {
        data: seed,
    });
    expect(response.ok(), await response.text()).toBe(true);
}

/** Find a row by public id, failing the spec when the fixture lacks it. */
export function rowOf<T extends { publicId: string }>(
    rows: T[],
    publicId: string
): T {
    const row = rows.find((item) => item.publicId === publicId);
    if (!row) throw new Error(`No synced row ${publicId}`);
    return row;
}

/**
 * Give the mobile PWA its first sync before a spec opens a deep link, as on a
 * device that has synced before. On a device without a copy the bootstrap
 * gate swaps the app out and back in, which remounts the router on Home (see
 * ``mobile.sync-bootstrap.spec.ts``). The calls the first load made are
 * cleared, so specs count only their own.
 */
export async function syncMobileDevice(page: Page): Promise<void> {
    await page.goto(mobile + "/");
    await expect
        .poll(
            () =>
                page.evaluate(async (name) => {
                    const databases = await indexedDB.databases();
                    if (!databases.some((db) => db.name === name)) return false;
                    return new Promise<boolean>((resolve) => {
                        const open = indexedDB.open(name);
                        open.onerror = () => resolve(false);
                        open.onsuccess = () => {
                            const db = open.result;
                            try {
                                const read = db
                                    .transaction("state")
                                    .objectStore("state")
                                    .get("meta");
                                read.onsuccess = () => {
                                    db.close();
                                    resolve(read.result?.cursor != null);
                                };
                                read.onerror = () => {
                                    db.close();
                                    resolve(false);
                                };
                            } catch {
                                db.close();
                                resolve(false);
                            }
                        };
                    });
                }, SYNC_DATABASE),
            { timeout: 20000 }
        )
        .toBe(true);
    await page.request.delete(backend + "/__fixture/calls");
}
