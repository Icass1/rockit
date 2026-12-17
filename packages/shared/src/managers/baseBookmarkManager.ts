import type { BookmarkResponse, SyncBookmarkRow } from "@/dto";
import { getRockIt } from "@/rockit/rockitRef";
import {
    createArrayAtom,
    createAtom,
    type ReadonlyArrayAtom,
    type ReadonlyAtom,
} from "@/lib/store";
import { bookmarkCommands } from "@/lib/sync/domain/commands/bookmarkCommands";
import { selectMediaBookmarks } from "@/lib/sync/domain/selectors/bookmarkSelectors";
import {
    getActiveSync,
    subscribeActiveSync,
} from "@/lib/sync/engine/activeSync";

export type EBookmarkMode = SyncBookmarkRow["mode"];

/**
 * Bookmarks of the current media, on every platform. They are read from the
 * synced ``bookmarks`` rows and written through bookmark mutations, so an
 * edit shows at once and reaches the user's other devices; a refused one is
 * reported by the sync rejection toast. Platforms add only their views.
 */
export class BaseBookmarkManager {
    protected _currentMediaBookmarksAtom = createArrayAtom<BookmarkResponse>(
        []
    );
    protected _showPopupAtom = createAtom<boolean>(false);
    protected _editingBookmarkAtom = createAtom<BookmarkResponse | null>(null);
    private _stops: (() => void)[] = [];
    private _stopQuery?: () => void;
    private _mediaPublicId?: string;

    /** Follow the current media's bookmarks; calling it again does nothing. */
    start(): void {
        if (this._stops.length) return;
        this._stops = [
            subscribeActiveSync(() => this._follow()),
            getRockIt().queueManager.currentMediaAtom.listen(() =>
                this._follow()
            ),
        ];
    }

    stop(): void {
        for (const stop of this._stops) stop();
        this._stops = [];
        this._stopQuery?.();
        this._stopQuery = undefined;
        this._mediaPublicId = undefined;
        this._currentMediaBookmarksAtom.set([]);
        this.hidePopup();
    }

    /** Read the current media's rows from the signed-in account's copy. */
    private _follow(): void {
        const sync = getActiveSync();
        const mediaPublicId = getRockIt().queueManager.currentMedia?.publicId;
        this._stopQuery?.();
        this._stopQuery = undefined;
        if (mediaPublicId !== this._mediaPublicId) this.hidePopup();
        this._mediaPublicId = mediaPublicId;
        if (!sync || !mediaPublicId) {
            this._currentMediaBookmarksAtom.set([]);
            return;
        }
        const query = sync.client.query((reader) =>
            selectMediaBookmarks(reader, mediaPublicId)
        );
        this._stopQuery = query.subscribe((bookmarks) =>
            this._currentMediaBookmarksAtom.set([...bookmarks])
        );
    }

    private _vocabulary() {
        return getRockIt().vocabularyManager.vocabulary;
    }

    /** Add a bookmark to ``mediaPublicId``, by default the current media. */
    async createBookmarkAsync(
        timestamp: number,
        description: string | null,
        mode: EBookmarkMode = "NOTHING",
        mediaPublicId = getRockIt().queueManager.currentMedia?.publicId
    ): Promise<boolean> {
        const sync = getActiveSync();
        if (!sync || !mediaPublicId) return false;
        bookmarkCommands.add(sync.client, {
            mediaPublicId,
            timestamp,
            description,
            mode,
        });
        getRockIt().notificationManager.notifySuccess(
            this._vocabulary().MOBILE_BOOKMARK_SAVED
        );
        return true;
    }

    /** Change a bookmark; a null field keeps its value. */
    async updateBookmarkAsync(
        publicId: string,
        timestamp: number | null,
        description: string | null,
        mode: EBookmarkMode | null
    ): Promise<boolean> {
        const sync = getActiveSync();
        if (!sync) return false;
        bookmarkCommands.update(sync.client, publicId, {
            timestamp: timestamp ?? undefined,
            description: description ?? undefined,
            mode: mode ?? undefined,
        });
        getRockIt().notificationManager.notifySuccess(
            this._vocabulary().MOBILE_BOOKMARK_UPDATED
        );
        return true;
    }

    async deleteBookmarkAsync(publicId: string): Promise<boolean> {
        const sync = getActiveSync();
        if (!sync) return false;
        bookmarkCommands.remove(sync.client, publicId);
        getRockIt().notificationManager.notifySuccess(
            this._vocabulary().MOBILE_BOOKMARK_DELETED
        );
        return true;
    }

    skipToNextBookmark(): boolean {
        const bookmarks = this._currentMediaBookmarksAtom.get();
        const player = getRockIt().mediaPlayerManager;
        const currentTime = player.currentTimeAtom.get();
        if (!bookmarks.length || currentTime === null) return false;
        const next = bookmarks.find((b) => b.timestamp > currentTime + 0.5);
        if (!next) return false;
        player.setCurrentTime(next.timestamp, true);
        return true;
    }

    skipToPrevBookmark(): boolean {
        const bookmarks = this._currentMediaBookmarksAtom.get();
        const player = getRockIt().mediaPlayerManager;
        const currentTime = player.currentTimeAtom.get();
        if (!bookmarks.length || currentTime === null) return false;
        const prev = [...bookmarks]
            .reverse()
            .find((b) => b.timestamp < currentTime - 0.5);
        if (prev) {
            player.setCurrentTime(prev.timestamp, true);
            return true;
        }
        if (
            currentTime >= bookmarks[0].timestamp - 0.5 &&
            bookmarks[0].timestamp > 0.5
        ) {
            player.setCurrentTime(0, true);
            return true;
        }
        return false;
    }

    openEditForBookmark(publicId: string): void {
        const bookmark = this._currentMediaBookmarksAtom
            .get()
            .find((b) => b.publicId === publicId);
        if (!bookmark) return;
        this._editingBookmarkAtom.set(bookmark);
        this._showPopupAtom.set(true);
    }

    togglePopup(): void {
        const isOpening = !this._showPopupAtom.get();
        if (isOpening) this._editingBookmarkAtom.set(null);
        this._showPopupAtom.set(isOpening);
    }

    hidePopup(): void {
        this._editingBookmarkAtom.set(null);
        this._showPopupAtom.set(false);
    }

    clearEditingBookmark(): void {
        this._editingBookmarkAtom.set(null);
    }

    get currentMediaBookmarksAtom(): ReadonlyArrayAtom<BookmarkResponse> {
        return this._currentMediaBookmarksAtom.getReadonlyAtom();
    }

    get showPopupAtom(): ReadonlyAtom<boolean> {
        return this._showPopupAtom.getReadonlyAtom();
    }

    get editingBookmarkAtom(): ReadonlyAtom<BookmarkResponse | null> {
        return this._editingBookmarkAtom.getReadonlyAtom();
    }
}
