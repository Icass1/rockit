import { type BookmarkResponse } from "@/dto";
import {
    BaseBookmarkManager,
    type EBookmarkMode,
} from "@/managers/baseBookmarkManager";

export type { EBookmarkMode };

export const BOOKMARK_MODE_COLORS: Record<EBookmarkMode, string> = {
    NOTHING: "var(--theme-bookmark-none)",
    AUTOSKIP: "var(--theme-bookmark-autoskip)",
    REPEAT_FROM_BEGINNING: "var(--theme-bookmark-repeat)",
    PREVIOUS_BOOKMARK: "var(--theme-bookmark-previous)",
};

export const BOOKMARK_MODE_MUTED_COLORS: Record<EBookmarkMode, string> = {
    NOTHING: "var(--theme-bookmark-none-muted)",
    AUTOSKIP: "var(--theme-bookmark-autoskip-muted)",
    REPEAT_FROM_BEGINNING: "var(--theme-bookmark-repeat-muted)",
    PREVIOUS_BOOKMARK: "var(--theme-bookmark-previous-muted)",
};

/** A bookmark labels the section from its timestamp up to the next bookmark. */
export function getCurrentBookmark(
    bookmarks: readonly BookmarkResponse[],
    mediaPublicId: string,
    currentTime: number | null
): BookmarkResponse | null {
    if (currentTime === null) return null;

    let current: BookmarkResponse | null = null;
    for (const bookmark of bookmarks) {
        if (
            bookmark.mediaPublicId === mediaPublicId &&
            bookmark.timestamp <= currentTime &&
            (!current || bookmark.timestamp > current.timestamp)
        ) {
            current = bookmark;
        }
    }
    return current;
}

/**
 * The shared bookmark manager. Bookmarks come from the synced rows and are
 * written through bookmark mutations; the server never renders here.
 */
export class BookmarkManager extends BaseBookmarkManager {
    override start(): void {
        if (typeof window === "undefined") return;
        super.start();
    }
}
