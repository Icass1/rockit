import "server-only";
import type { UserStatsResponse } from "@/dto";
import type { InitialLibrary } from "@/models/interfaces/initialLibrary";
import type { SyncLibraryEntry } from "@/models/interfaces/syncLibrary";
import { ServerHttp } from "@/lib/api/server";
import { newestFirst } from "@/lib/sync/domain/selectors/librarySelectors";
import { LIBRARY_PAGE_SIZE } from "@/lib/utils/libraryPage";

/** How long a normal page load waits for the library before going without it. */
const LIBRARY_WAIT_MS = 500;

/** One more than a page, so "load more" shows exactly when it will later. */
function firstPage<T extends { publicId: string }>(
    entries: SyncLibraryEntry<T>[]
): SyncLibraryEntry<T>[] {
    return newestFirst(entries).slice(0, LIBRARY_PAGE_SIZE + 1);
}

async function getItems(): Promise<InitialLibrary["items"] | null> {
    const response = await ServerHttp.getUserLibraryMedias();
    if (!response.isOk()) return null;
    const { albums, playlists, songs, videos, stations } = response.result;
    return {
        albums: firstPage(albums),
        playlists: firstPage(playlists),
        songs: firstPage(songs),
        videos: firstPage(videos),
        stations: firstPage(stations),
    };
}

async function getTopAlbums(): Promise<UserStatsResponse["topAlbums"] | null> {
    const response = await ServerHttp.getUserStats({
        range: "30d",
        start: null,
        end: null,
        timezoneOffsetMinutes: 0,
    });
    return response.isOk() ? response.result.topAlbums : null;
}

/** The complete first view, for the page the service worker keeps. */
export async function getLibrarySnapshot(): Promise<InitialLibrary | null> {
    const [items, topAlbums] = await Promise.all([getItems(), getTopAlbums()]);
    return items && { items, topAlbums };
}

/** The library for a normal page load, or null when it takes too long. */
export async function getInitialLibrary(): Promise<InitialLibrary | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const items = await Promise.race([
        getItems().catch(() => null),
        new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), LIBRARY_WAIT_MS);
        }),
    ]);
    clearTimeout(timer);
    return items && { items, topAlbums: null };
}
