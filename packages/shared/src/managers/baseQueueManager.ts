import {
    buildRecommendationQueue,
    recommendationWindowSize,
} from "@/audio/recommendationQueue";
import {
    type BaseAlbumWithSongsResponse,
    type BaseSearchResultsItem,
    type BaseSongWithAlbumResponse,
    type CurrentMediaMessage,
    type CurrentQueueMessageRequestItem,
    type DownloadProgressMessage,
    type QueueResponse,
    type SpotifyChartResponse,
} from "@/dto";
import { getRockIt } from "@/rockit/rockitRef";
import { shuffle } from "@/utils/arrayTools";
import { getLiveStreamUrl } from "@/utils/liveStream";
import { EQueueType } from "@/models/enums/queueType";
import { ERepeatMode } from "@/models/enums/repeatMode";
import type { ListenTogetherQueueSnapshot } from "@/models/interfaces/listeningQueueSnapshot";
import { type QueueMediaItem } from "@/models/interfaces/queue";
import type { AutoplayRecommendation } from "@/models/types/autoplayRecommendation";
import {
    isPlayable,
    isQueueable,
    isStation,
    type TDownloadableMedia,
    type TListMedia,
    type TPlayableMedia,
    type TQueueMedia,
} from "@/models/types/media";
import { EWebSocketMessage } from "@/models/types/webSocketMessages";
import { getHomeMixTrack } from "@/lib/homeMix";
import { chartKeyForCollection } from "@/lib/spotifyCharts";
import {
    createArrayAtom,
    createAtom,
    type ReadonlyArrayAtom,
    type ReadonlyAtom,
} from "@/lib/store";

/**
 * Shared queue orchestration. Contains no direct audio/video API — it drives
 * the media player through the registry and reads collaborators (websocket,
 * user, bookmark). Ported from the canonical web implementation.
 */
const AUTOPLAY_LOAD_DELAY_MS = 700;
/** When no audio has arrived by then, the download continues without playing. */
const LIVE_START_TIMEOUT_MS = 120_000;
/** Refresh suggestions when the current song is within this many positions of
 * the queue's end — earlier positions never consume them. */
const AUTOPLAY_NEAR_END_OFFSET = 2;
export class BaseQueueManager {
    // #region: Atoms

    private _pendingSelectionAtom = createAtom<TPlayableMedia | undefined>();
    get pendingSelectionAtom(): ReadonlyAtom<TPlayableMedia | undefined> {
        return this._pendingSelectionAtom.getReadonlyAtom();
    }

    protected _currentMediaAtom = createAtom<TPlayableMedia | undefined>();
    protected _currentListAtom = createAtom<string | undefined>();

    protected _queueAtom = createArrayAtom<QueueMediaItem>([]);
    protected _sortedQueueAtom = createArrayAtom<QueueMediaItem>([]);
    protected _currentQueueMediaIdAtom = createAtom<number | null>(0);
    protected _queueTotalAtom = createAtom(0);
    protected _queuePageSize = 50;
    private _queuePageType: EQueueType | undefined;
    private _serverQueue = false;
    private _synchronizeLocalQueue = true;
    protected _queuePages = new Map<number, QueueMediaItem[]>();
    protected _queuePageLoads = new Map<number, Promise<boolean>>();
    protected _queueGeneration = 0;
    /** Recommended songs shown under the queue and played once it runs out. */
    protected _autoplayAtom = createArrayAtom<TQueueMedia>([]);
    /** Song the current suggestions were built from, so they are only
     * refetched when the queue actually moves on to something else. */
    protected _autoplaySeedPublicId: string | undefined;
    protected _autoplayQueueIdentity: object | undefined;
    protected _autoplayRecommendationsAtom =
        createArrayAtom<AutoplayRecommendation>([]);
    protected _autoplayPreparing = false;
    protected _autoplayLoadingAtom = createAtom<boolean>(false);
    protected _autoplayLoading: Promise<void> | undefined;
    protected _autoplayPrepareTimer: ReturnType<typeof setTimeout> | undefined;

    /** Pending autoplay refresh (debounced), so a burst of track changes near
     * the end of the queue becomes a single request. */
    protected _autoplayLoadTimer: ReturnType<typeof setTimeout> | undefined;

    protected _lastNavigationDirection: 1 | -1 = 1;
    protected _init = false;
    private _hasInitialQueue = false;
    private _initialMediaPending = false;
    private _initialization?: Promise<void>;
    protected _lifecycleGeneration = 0;
    private _refreshRequest = 0;
    private _playRequest = 0;
    private readonly _downloadRefreshes = new Map<string, number>();
    private readonly _chartDownloadRequests = new Set<string>();
    private _downloadRefreshSequence = 0;
    private _cleanup: (() => void)[] = [];

    protected sortedQueue: QueueMediaItem[] = [];
    protected randomQueue: QueueMediaItem[] = [];

    // #endregion: Atoms

    // #region: Constructor

    seedQueue(queue: QueueResponse): void {
        if (this._init || this._hasInitialQueue) return;
        this._applyQueueResponse(queue);
        this._hasInitialQueue = true;
        this._initialMediaPending = true;
    }

    init(): Promise<void> {
        if (this._init) return this._initialization ?? Promise.resolve();
        this._init = true;
        const generation = ++this._lifecycleGeneration;
        const {
            webSocketManager: socket,
            mediaPlayerManager: player,
            userManager: user,
        } = getRockIt();
        const isCurrent = (): boolean =>
            generation === this._lifecycleGeneration;
        const onCurrentQueue = (): void => {
            if (isCurrent()) void this.refreshAsync(false);
        };
        const onCurrentMedia = (data: CurrentMediaMessage): void => {
            if (isCurrent()) this._handleCurrentMedia(data);
        };
        const schedule = (): void => {
            if (isCurrent()) this._scheduleAutoplayLoad();
        };
        const onDownload = (data: DownloadProgressMessage): void => {
            if (isCurrent() && data.status === "COMPLETED")
                void this.refreshDownloadedMediaAsync(data.mediaPublicId);
        };
        socket.onMessage(EWebSocketMessage.DownloadProgress, onDownload);
        socket.onMessage(EWebSocketMessage.CurrentQueue, onCurrentQueue);
        socket.onMessage(EWebSocketMessage.CurrentMedia, onCurrentMedia);
        this._cleanup = [
            () =>
                socket.offMessage(
                    EWebSocketMessage.DownloadProgress,
                    onDownload
                ),
            () =>
                socket.offMessage(
                    EWebSocketMessage.CurrentQueue,
                    onCurrentQueue
                ),
            () =>
                socket.offMessage(
                    EWebSocketMessage.CurrentMedia,
                    onCurrentMedia
                ),
            this._currentMediaAtom.listen(schedule),
            player.playingAtom.listen(schedule),
            user.repeatModeAtom.listen(schedule),
        ];
        this._initialization = (async (): Promise<void> => {
            if (this._hasInitialQueue) {
                if (this._initialMediaPending) {
                    this._initialMediaPending = false;
                    void player.setMedia(true);
                }
            } else await this._refreshQueueAsync();
            if (!isCurrent()) return;
            socket.requestPlaybackState();
            this._scheduleAutoplayLoad();
        })();
        return this._initialization;
    }

    /** Release integrations without interrupting the current transport or queue. */
    stop(): void {
        this._pendingSelectionAtom.set(undefined);
        this._init = false;
        this._initialization = undefined;
        this._lifecycleGeneration++;
        this._refreshRequest++;
        this._downloadRefreshes.clear();
        this._queueGeneration++;
        for (const cleanup of this._cleanup) cleanup();
        this._cleanup = [];
        this._queuePageLoads.clear();
        clearTimeout(this._autoplayLoadTimer);
        clearTimeout(this._autoplayPrepareTimer);
        this._autoplayLoadTimer = undefined;
        this._autoplayPrepareTimer = undefined;
        this._autoplayPreparing = false;
        this._autoplayLoading = undefined;
        this._autoplayLoadingAtom.set(false);
        this._autoplaySeedPublicId = undefined;
        this._autoplayQueueIdentity = undefined;
    }

    /** Called after stop when the authenticated account is discarded. */
    reset(): void {
        this._serverQueue = false;
        this._synchronizeLocalQueue = true;
        this.stop();
        this._hasInitialQueue = false;
        this._initialMediaPending = false;
        this._queuePages.clear();
        this.sortedQueue = [];
        this.randomQueue = [];
        this._queueAtom.set([]);
        this._sortedQueueAtom.set([]);
        this._queueTotalAtom.set(0);
        this._currentQueueMediaIdAtom.set(null);
        this._pendingSelectionAtom.set(undefined);
        this._currentMediaAtom.set(undefined);
        this._currentListAtom.set(undefined);
        this._lastNavigationDirection = 1;
        this._setRecommendations([]);
    }

    /** Refresh recording metadata without replacing queue occurrences or restarting audio. */
    async refreshDownloadedMediaAsync(publicId: string): Promise<boolean> {
        if (
            !this._init ||
            !this._queueAtom
                .get()
                .some((item) => item.media.publicId === publicId)
        )
            return false;
        const lifecycle = this._lifecycleGeneration,
            queue = this._queueGeneration;
        const request = ++this._downloadRefreshSequence;
        this._downloadRefreshes.set(publicId, request);
        try {
            const response = await getRockIt().http.getMediaAsync(publicId);
            if (
                !this._init ||
                lifecycle !== this._lifecycleGeneration ||
                queue !== this._queueGeneration ||
                this._downloadRefreshes.get(publicId) !== request ||
                !response.isOk()
            )
                return false;
            const updated = response.result.media;
            const existing = this._queueAtom
                .get()
                .find((item) => item.media.publicId === publicId);
            if (
                updated.publicId !== publicId ||
                !isPlayable(updated) ||
                updated.type !== existing?.media.type
            )
                return false;
            const patch = (items: QueueMediaItem[]): QueueMediaItem[] =>
                items.map((item) =>
                    item.media.publicId === publicId
                        ? { ...item, media: updated }
                        : item
                );
            this.sortedQueue = patch(this.sortedQueue);
            this.randomQueue = patch(this.randomQueue);
            for (const [offset, items] of this._queuePages)
                this._queuePages.set(offset, patch(items));
            this._sortedQueueAtom.set([...this.sortedQueue]);
            this._queueAtom.set(patch([...this._queueAtom.get()]));
            if (this._currentMediaAtom.get()?.publicId === publicId)
                this._currentMediaAtom.set(updated);
            return true;
        } catch {
            return false;
        } finally {
            if (this._downloadRefreshes.get(publicId) === request)
                this._downloadRefreshes.delete(publicId);
        }
    }

    async refreshAsync(updateCurrentMedia = true): Promise<void> {
        const generation = this._lifecycleGeneration;
        if (await this._refreshQueueAsync(updateCurrentMedia)) {
            if (generation === this._lifecycleGeneration)
                getRockIt().webSocketManager.requestPlaybackState();
        }
    }

    protected _handleCurrentMedia = (data: CurrentMediaMessage): void => {
        const queue = this._queueAtom.get();
        const item = queue.find(
            (item): boolean =>
                item.queueMediaId === data.queueMediaId &&
                item.media.publicId === data.mediaPublicId
        );

        if (item) {
            this._updateNavigationDirection(queue, data.queueMediaId);
            this._currentQueueMediaIdAtom.set(data.queueMediaId);
            this._currentMediaAtom.set(item.media);
            this._currentListAtom.set(item.listPublicId ?? undefined);
            this._prefetchQueuePageNearEnd(queue);
            void getRockIt().mediaPlayerManager.setMedia(
                false,
                data.playbackId,
                data.currentTimeMs,
                data.isPlaybackOwner
            );
        }
    };

    protected async _refreshQueueAsync(
        updateCurrentMedia: boolean = true
    ): Promise<boolean> {
        const generation = this._lifecycleGeneration;
        const queueGeneration = this._queueGeneration;
        const request = ++this._refreshRequest;
        const response = await getRockIt().http.getQueue(
            undefined,
            this._queuePageSize,
            getRockIt().userManager.queueTypeAtom.get()
        );

        if (
            generation !== this._lifecycleGeneration ||
            request !== this._refreshRequest ||
            queueGeneration !== this._queueGeneration
        )
            return false;
        if (response.isNotOk()) {
            getRockIt().notificationManager.notifyError(
                getRockIt().vocabularyManager.vocabulary.ERROR_GETTING_QUEUE
            );
            return false;
        }

        if (response.isOk()) {
            this._applyQueueResponse(response.result, updateCurrentMedia);
            if (updateCurrentMedia)
                void getRockIt().mediaPlayerManager.setMedia(true);
            return true;
        }
        return false;
    }

    protected _applyQueueResponse(
        queue: QueueResponse,
        updateCurrentMedia: boolean = true
    ): void {
        this._hasInitialQueue = true;
        this._queueGeneration += 1;
        this._queuePages.clear();
        this._queuePageLoads.clear();
        this._serverQueue = true;
        this._synchronizeLocalQueue = true;
        this._queuePageType = EQueueType[queue.queueType];
        this._queuePages.set(queue.offset, queue.queue);
        this._queueTotalAtom.set(queue.total);
        if (updateCurrentMedia)
            this._currentQueueMediaIdAtom.set(queue.currentQueueMediaId);

        this.sortedQueue = [...queue.queue]
            .sort((a, b): number => a.sortedIndex - b.sortedIndex)
            .map(({ ...item }): QueueMediaItem => item);
        this._sortedQueueAtom.set([...this.sortedQueue]);
        this.randomQueue = [...queue.queue]
            .sort((a, b): number => a.randomIndex - b.randomIndex)
            .map(({ ...item }): QueueMediaItem => item);

        if (queue.queueType === EQueueType.RANDOM)
            this._queueAtom.set(this.randomQueue);
        else if (queue.queueType === EQueueType.SORTED)
            this._queueAtom.set(this.sortedQueue);

        const currentMedia = this._queueAtom
            .get()
            .find(
                (media): boolean =>
                    media.queueMediaId === this._currentQueueMediaIdAtom.get()
            );

        if (updateCurrentMedia) this._currentMediaAtom.set(currentMedia?.media);
        this._currentListAtom.set(currentMedia?.listPublicId ?? undefined);
    }

    /** Load the page after the currently loaded range for playback or scrolling. */
    async loadNextQueuePageAsync(): Promise<boolean> {
        const nextOffset = this._getNextQueueOffset();
        if (nextOffset >= this._queueTotalAtom.get()) return false;
        return this._loadQueuePageAsync(nextOffset);
    }

    /** Load the page before the currently loaded range when scrolling upward. */
    async loadPreviousQueuePageAsync(): Promise<boolean> {
        const firstOffset = Math.min(...this._queuePages.keys());
        if (!Number.isFinite(firstOffset) || firstOffset <= 0) return false;
        return this._loadQueuePageAsync(
            Math.max(0, firstOffset - this._queuePageSize)
        );
    }

    private _getNextQueueOffset(): number {
        let nextOffset = 0;
        for (const [offset, items] of this._queuePages) {
            nextOffset = Math.max(nextOffset, offset + items.length);
        }
        return nextOffset;
    }

    private _prefetchQueuePageNearEnd(queue: QueueMediaItem[]): void {
        const currentIndex = queue.findIndex(
            (item) => item.queueMediaId === this.currentQueueMediaId
        );
        if (
            currentIndex >= 0 &&
            queue.length - currentIndex <= 6 &&
            this.hasNextQueuePage
        ) {
            void this.loadNextQueuePageAsync();
        }
    }

    private async _loadQueuePageAsync(
        offset: number,
        replacePages = false
    ): Promise<boolean> {
        const existingLoad = this._queuePageLoads.get(offset);
        if (existingLoad) return existingLoad;
        if (this._queuePages.has(offset)) return false;

        const load = (async (): Promise<boolean> => {
            const generation = this._queueGeneration;
            const currentId = this.currentQueueMediaId;
            const response = await getRockIt().http.getQueue(
                offset,
                this._queuePageSize,
                getRockIt().userManager.queueTypeAtom.get()
            );
            if (generation !== this._queueGeneration) return false;
            if (response.isNotOk()) {
                getRockIt().notificationManager.notifyError(response.message);
                return false;
            }
            const page = response.result;
            if (!page) return false;

            if (replacePages) {
                if (currentId !== this.currentQueueMediaId) return false;
                this._queueGeneration += 1;
                this._queuePageLoads.clear();
                this._queuePages.clear();
            }
            this._queuePages.set(page.offset, page.queue);
            this._queueTotalAtom.set(page.total);
            const itemsById = new Map<number, QueueMediaItem>();
            for (const page of this._queuePages.values())
                for (const item of page) itemsById.set(item.queueMediaId, item);
            const items = [...itemsById.values()];
            this.sortedQueue = [...items].sort(
                (a, b) => (a.sortedIndex ?? 0) - (b.sortedIndex ?? 0)
            );
            this.randomQueue = [...items].sort(
                (a, b) => (a.randomIndex ?? 0) - (b.randomIndex ?? 0)
            );
            const queueType = getRockIt().userManager.queueTypeAtom.get();
            this._queueAtom.set(
                queueType === EQueueType.RANDOM
                    ? [...this.randomQueue]
                    : [...this.sortedQueue]
            );
            this._sortedQueueAtom.set([...this.sortedQueue]);
            return page.queue.length > 0;
        })();
        this._queuePageLoads.set(offset, load);
        try {
            return await load;
        } finally {
            if (this._queuePageLoads.get(offset) === load)
                this._queuePageLoads.delete(offset);
        }
    }

    // #endregion: Constructor

    // #region: Methods

    protected _captureQueueWork(): () => boolean {
        const lifecycle = this._lifecycleGeneration;
        const queue = this._queueGeneration;
        return (): boolean =>
            lifecycle === this._lifecycleGeneration &&
            queue === this._queueGeneration;
    }

    protected _beginPlaybackSelection(): () => boolean {
        this._pendingSelectionAtom.set(undefined);
        const lifecycle = this._lifecycleGeneration;
        const request = ++this._playRequest;
        return (): boolean =>
            lifecycle === this._lifecycleGeneration &&
            request === this._playRequest;
    }

    /**
     * Fetch the playable medias of a list. Default resolves albums through the
     * HTTP client; a platform subclass may override for local caching.
     */
    protected async getAlbumAsync(
        publicId: string
    ): Promise<BaseAlbumWithSongsResponse | undefined> {
        const isCurrent = this._captureQueueWork();
        const response = await getRockIt().http.getAlbum(publicId);
        if (!isCurrent()) return undefined;
        if (response.isOk()) {
            return response.result;
        }
        getRockIt().notificationManager.notifyError(
            getRockIt().vocabularyManager.vocabulary.ERROR_GETTING_ALBUM
        );
        return undefined;
    }

    refreshQueueOrder(): void {
        void this._refreshQueueAsync(false);
    }

    updateQueue(shuffleRandom?: boolean): void {
        if (!this._serverQueue) {
            this._queueTotalAtom.set(this.sortedQueue.length);
            this._queuePages.clear();
            if (this.sortedQueue.length)
                this._queuePages.set(0, this.sortedQueue);
        }
        const queueType = getRockIt().userManager.queueTypeAtom.get();
        if (this._serverQueue && this._queuePageType !== queueType) {
            void this._refreshQueueAsync(false);
            return;
        }

        if (queueType === EQueueType.RANDOM) {
            if (shuffleRandom && !this._serverQueue) {
                const previous = this.randomQueue;
                const current = previous.find(
                    (item) => item.queueMediaId === this.currentQueueMediaId
                );
                const remaining = shuffle(
                    previous.filter((item) => item !== current)
                );
                const firstUnplayed = current ? 1 : 0;
                const order = current ? [current, ...remaining] : remaining;
                if (
                    remaining.length > 1 &&
                    order.every((item, index) => item === previous[index])
                ) {
                    [order[firstUnplayed], order[firstUnplayed + 1]] = [
                        order[firstUnplayed + 1],
                        order[firstUnplayed],
                    ];
                }
                this.randomQueue = order;
            }
            this._queueAtom.set([...this.randomQueue]);
        } else if (queueType === EQueueType.SORTED)
            this._queueAtom.set([...this.sortedQueue]);

        const currentMedia = this._queueAtom
            .get()
            .find(
                (media): boolean =>
                    media.queueMediaId === this._currentQueueMediaIdAtom.get()
            );

        this._currentMediaAtom.set(currentMedia?.media);
        this._currentListAtom.set(currentMedia?.listPublicId ?? undefined);
        this._sortedQueueAtom.set([...this.sortedQueue]);
        this._sendCurrentQueue();
    }

    protected _sendCurrentQueue(): void {
        // Server pages are a view, never a replacement snapshot of the queue.
        if (this._serverQueue || !this._synchronizeLocalQueue) return;
        const randomIndexByQueueMediaId = new Map<number, number>();
        this.randomQueue.forEach((item, index): void => {
            randomIndexByQueueMediaId.set(item.queueMediaId, index);
        });

        getRockIt().webSocketManager.sendCurrentQueue({
            queue: this.sortedQueue.map(
                (item, index): CurrentQueueMessageRequestItem => {
                    const sortedIndex = index;
                    const randomIndex =
                        randomIndexByQueueMediaId.get(item.queueMediaId) ?? 0;
                    return {
                        listPublicId: item.listPublicId,
                        mediaPublicId: item.media.publicId,
                        queueMediaId: item.queueMediaId,
                        randomIndex,
                        sortedIndex,
                        startTimeMs: item.startTimeMs ?? null,
                        endTimeMs: item.endTimeMs ?? null,
                    };
                }
            ),
        });
    }

    skipBack(): void {
        const jumped =
            !this.hasCurrentTimeBounds &&
            getRockIt().bookmarkManager.skipToPrevBookmark();
        if (jumped) return;

        const currentTime = getRockIt().mediaPlayerManager.currentTime;
        const start = (this.currentQueueItem?.startTimeMs ?? 0) / 1000;
        if (currentTime - start >= 3) {
            getRockIt().mediaPlayerManager.setCurrentTime(start, true);
            return;
        }

        this._lastNavigationDirection = -1;
        if (this.currentMedia?.publicId)
            getRockIt().webSocketManager.sendSkipClicked({
                direction: "PREVIOUS",
                mediaPublicId: this.currentMedia.publicId,
            });
        const currentQueueMediaId = this.currentQueueMediaId;
        const queue = this.queue;
        if (!queue.length) return;

        const currentIndex = queue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );

        if (currentIndex === 0 && Math.min(...this._queuePages.keys()) > 0) {
            void this._skipBackAfterLoadingAsync(currentQueueMediaId);
            return;
        }
        if (currentIndex === 0 && this.hasNextQueuePage) {
            void this._wrapBackToQueueEndAsync();
            return;
        }

        const prevIndex = (currentIndex - 1 + queue.length) % queue.length;
        this.setQueueMediaId(queue[prevIndex].queueMediaId, -1);
        getRockIt().mediaPlayerManager.play();
    }

    skipForward(): void {
        const jumped =
            !this.hasCurrentTimeBounds &&
            getRockIt().bookmarkManager.skipToNextBookmark();
        if (jumped) return;

        this._lastNavigationDirection = 1;
        if (this.currentMedia?.publicId)
            getRockIt().webSocketManager.sendSkipClicked({
                direction: "NEXT",
                mediaPublicId: this.currentMedia.publicId,
            });
        const currentQueueMediaId = this.currentQueueMediaId;
        const queue = this.queue;
        if (!queue.length) return;

        const currentIndex = queue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );

        if (
            currentIndex === queue.length - 1 &&
            this._getNextQueueOffset() < this._queueTotalAtom.get()
        ) {
            void this._skipForwardAfterLoadingAsync(currentQueueMediaId);
            return;
        }
        if (currentIndex === queue.length - 1 && this.hasPreviousQueuePage) {
            void this._wrapForwardToQueueStartAsync();
            return;
        }

        const nextIndex = (currentIndex + 1) % queue.length;
        this.setQueueMediaId(queue[nextIndex].queueMediaId, 1);
        getRockIt().mediaPlayerManager.play();
    }

    private async _skipForwardAfterLoadingAsync(
        currentQueueMediaId: number | null
    ): Promise<void> {
        const generation = this._lifecycleGeneration;
        const queueGeneration = this._queueGeneration;
        if (
            !(await this.loadNextQueuePageAsync()) ||
            generation !== this._lifecycleGeneration ||
            queueGeneration !== this._queueGeneration ||
            currentQueueMediaId !== this.currentQueueMediaId
        )
            return;
        const queue = this.queue;
        const currentIndex = queue.findIndex(
            (item) => item.queueMediaId === currentQueueMediaId
        );
        const nextItem = queue[currentIndex + 1];
        if (!nextItem) return;
        this._lastNavigationDirection = 1;
        this.setQueueMediaId(nextItem.queueMediaId, 1);
        getRockIt().mediaPlayerManager.play();
    }

    private async _skipBackAfterLoadingAsync(
        currentQueueMediaId: number | null
    ): Promise<void> {
        const generation = this._lifecycleGeneration;
        const queueGeneration = this._queueGeneration;
        if (
            !(await this.loadPreviousQueuePageAsync()) ||
            generation !== this._lifecycleGeneration ||
            queueGeneration !== this._queueGeneration ||
            currentQueueMediaId !== this.currentQueueMediaId
        )
            return;
        const queue = this.queue;
        const currentIndex = queue.findIndex(
            (item) => item.queueMediaId === currentQueueMediaId
        );
        const previousItem = queue[currentIndex - 1];
        if (!previousItem) return;
        this._lastNavigationDirection = -1;
        this.setQueueMediaId(previousItem.queueMediaId, -1);
        getRockIt().mediaPlayerManager.play();
    }

    private async _wrapBackToQueueEndAsync(): Promise<void> {
        const generation = this._lifecycleGeneration;
        const queueGeneration = this._queueGeneration;
        const currentId = this.currentQueueMediaId;
        const offset = Math.max(
            this._getNextQueueOffset(),
            this._queueTotalAtom.get() - this._queuePageSize
        );
        if (
            !(await this._loadQueuePageAsync(offset, true)) ||
            generation !== this._lifecycleGeneration ||
            queueGeneration + 1 !== this._queueGeneration ||
            currentId !== this.currentQueueMediaId
        )
            return;
        const lastItem = this.queue.at(-1);
        if (!lastItem) return;
        this._lastNavigationDirection = -1;
        this.setQueueMediaId(lastItem.queueMediaId, -1);
        getRockIt().mediaPlayerManager.play();
    }

    private async _wrapForwardToQueueStartAsync(): Promise<void> {
        const generation = this._lifecycleGeneration;
        const queueGeneration = this._queueGeneration;
        const currentId = this.currentQueueMediaId;
        const offset = 0;
        if (
            !(await this._loadQueuePageAsync(offset, true)) ||
            generation !== this._lifecycleGeneration ||
            queueGeneration + 1 !== this._queueGeneration ||
            currentId !== this.currentQueueMediaId
        )
            return;
        const firstItem = this.queue[0];
        if (!firstItem) return;
        this._lastNavigationDirection = 1;
        this.setQueueMediaId(firstItem.queueMediaId, 1);
        getRockIt().mediaPlayerManager.play();
    }

    setMedia(
        medias: TQueueMedia[],
        listPublicId: string,
        synchronize = true,
        items?: QueueMediaItem[],
        options?: { preserveOrder: boolean }
    ): void {
        this._serverQueue = false;
        this._synchronizeLocalQueue = synchronize;
        this._pendingSelectionAtom.set(undefined);
        this._playRequest++;
        this._hasInitialQueue = true;
        this._initialMediaPending = false;
        this._queueGeneration += 1;
        this._queuePages.clear();
        this._queuePageLoads.clear();
        this._queueTotalAtom.set(medias.length);
        this.sortedQueue = medias.map((media, index): QueueMediaItem => {
            return {
                media: media,
                listPublicId: listPublicId,
                queueMediaId: index,
                sortedIndex: index,
                bookmarkName: items?.[index]?.bookmarkName ?? null,
                startTimeMs: items?.[index]?.startTimeMs ?? null,
                endTimeMs: items?.[index]?.endTimeMs ?? null,
            };
        });

        const randomOrder = options?.preserveOrder
            ? this.sortedQueue
            : shuffle(this.sortedQueue);
        this.randomQueue = randomOrder.map((item, randomIndex) => ({
            ...item,
            randomIndex,
        }));
        if (this.sortedQueue.length > 0)
            this._queuePages.set(0, this.sortedQueue);

        // Publish a locally constructed replacement before synchronizing it.
        this._queueAtom.set([
            ...(getRockIt().userManager.queueTypeAtom.get() ===
            EQueueType.RANDOM
                ? this.randomQueue
                : this.sortedQueue),
        ]);
        this.updateQueue();
    }

    async playShuffledSelectionAsync(
        listPublicId: string,
        load: (isCurrent: () => boolean) => Promise<TPlayableMedia[]>
    ): Promise<void> {
        const isCurrent = this._beginPlaybackSelection();
        const medias = await load(isCurrent);
        if (!isCurrent() || !medias.length) return;

        // A shuffled selection starts at the same head in either queue mode.
        this.setMedia(shuffle(medias), listPublicId, true, undefined, {
            preserveOrder: true,
        });
        this.setQueueMediaId(this.queue[0].queueMediaId);
        getRockIt().mediaPlayerManager.play();
    }

    moveToMedia(publicId: string): void {
        const media = this._queueAtom
            .get()
            .find((media): boolean => media.media.publicId === publicId);
        if (!media) {
            getRockIt().notificationManager.notifyError(
                getRockIt().vocabularyManager.vocabulary.QUEUE_MEDIA_NOT_FOUND
            );
            return;
        }
        getRockIt().webSocketManager.sendMediaClicked({
            mediaPublicId: publicId,
        });
        this.setQueueMediaId(media.queueMediaId);
    }

    protected _updateNavigationDirection(
        queue: QueueMediaItem[],
        targetId: number,
        direction?: 1 | -1
    ): void {
        if (direction !== undefined) {
            this._lastNavigationDirection = direction;
            return;
        }
        const previousIndex = queue.findIndex(
            (item) => item.queueMediaId === this.currentQueueMediaId
        );
        const targetIndex = queue.findIndex(
            (item) => item.queueMediaId === targetId
        );
        if (
            previousIndex >= 0 &&
            targetIndex >= 0 &&
            previousIndex !== targetIndex
        )
            this._lastNavigationDirection =
                targetIndex > previousIndex ? 1 : -1;
    }

    setQueueMediaId(): void;
    setQueueMediaId(queueMediaId: number, direction?: 1 | -1): void;
    setQueueMediaId(queueMediaId?: number, direction?: 1 | -1): void {
        this._pendingSelectionAtom.set(undefined);
        this._playRequest++;
        if (typeof queueMediaId === "number") {
            const queue = this._queueAtom.get();

            let media = queue.find(
                (media): boolean => media.queueMediaId === queueMediaId
            );

            if (!media) {
                getRockIt().notificationManager.notifyError(
                    getRockIt().vocabularyManager.vocabulary
                        .QUEUE_MEDIA_NOT_FOUND
                );
                return;
            }

            if (!isStation(media.media) && !media.media.downloaded) {
                getRockIt().notificationManager.notifyWarn(
                    getRockIt().vocabularyManager.vocabulary
                        .MEDIA_NOT_DOWNLOADED
                );
                const index = queue.indexOf(media);
                media = undefined;
                for (let i = 1; i < queue.length; i++) {
                    const nextIndex =
                        (index + (direction ?? 1) * i + queue.length) %
                        queue.length;
                    const candidate = queue[nextIndex];
                    if (
                        isStation(candidate.media) ||
                        candidate.media.downloaded
                    ) {
                        media = candidate;
                        break;
                    }
                }
                if (!media) {
                    getRockIt().mediaPlayerManager.pause();
                    this._currentQueueMediaIdAtom.set(null);
                    this._currentMediaAtom.set(undefined);
                    this._currentListAtom.set(undefined);
                    return;
                }
            }

            // Use visible queue positions, not numeric IDs (random queues reorder IDs).
            // Explicit next/previous wins at the wrap from either end of the queue.
            this._updateNavigationDirection(
                queue,
                media.queueMediaId,
                direction
            );

            // Publish only the final playable item, never an unavailable stopover.
            this._currentQueueMediaIdAtom.set(media.queueMediaId);
            this._currentMediaAtom.set(media.media);
            this._currentListAtom.set(media.listPublicId ?? undefined);
            this._prefetchQueuePageNearEnd(queue);
        } else {
            const queue = this.queue;
            if (queue.length === 0) return;

            if (getRockIt().userManager.queueType === EQueueType.RANDOM) {
                const randomItem =
                    queue[Math.floor(Math.random() * queue.length)];
                this.setQueueMediaId(randomItem.queueMediaId);
            } else if (
                getRockIt().userManager.queueType === EQueueType.SORTED
            ) {
                this.setQueueMediaId(queue[0].queueMediaId);
            } else {
                throw `Unkown queue type ${getRockIt().userManager.queueType}`;
            }
        }
    }

    setCurrentList(currentList: string | undefined): void {
        this._currentListAtom.set(currentList);
    }

    clearCurrentMedia(): void {
        this._playRequest++;
        this._currentMediaAtom.set(undefined);
    }

    async addListToQueueTopAsync(media: TListMedia): Promise<void> {
        const isCurrent = this._captureQueueWork();
        const medias = await this.getListQueueItemsAsync(media);
        if (!isCurrent() || medias.length === 0) return;

        const queueableMedias = medias.filter((item) =>
            isQueueable(item.media)
        );
        if (queueableMedias.length === 0) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync(
                queueableMedias.map((item) => item.media),
                media.publicId,
                "TOP",
                queueableMedias
            );
            return;
        }

        const currentMaxId = this.sortedQueue.reduce(
            (max, item): number => Math.max(max, item.queueMediaId),
            0
        );

        const newItems = queueableMedias.map((item, index): QueueMediaItem => ({
            ...item,
            queueMediaId: currentMaxId + 1 + index,
        }));

        this.sortedQueue = [...newItems, ...this.sortedQueue];
        this.randomQueue = [...shuffle(newItems), ...this.randomQueue];

        this.updateQueue();
    }

    async addListToQueueRandomAsync(media: TListMedia): Promise<void> {
        const isCurrent = this._captureQueueWork();
        const medias = await this.getListQueueItemsAsync(media);
        if (!isCurrent() || medias.length === 0) return;

        const queueableMedias = medias.filter((item) =>
            isQueueable(item.media)
        );
        if (queueableMedias.length === 0) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync(
                queueableMedias.map((item) => item.media),
                media.publicId,
                "RANDOM",
                queueableMedias
            );
            return;
        }

        const currentId = this.currentQueueMediaId;
        const maxId = this.sortedQueue.reduce(
            (max, item) => Math.max(max, item.queueMediaId),
            0
        );
        const items = queueableMedias.map((item, index) => ({
            ...item,
            queueMediaId: maxId + 1 + index,
        }));
        for (const queue of [this.sortedQueue, this.randomQueue]) {
            const currentIndex = queue.findIndex(
                (item) => item.queueMediaId === currentId
            );
            const start = currentIndex >= 0 ? currentIndex + 1 : queue.length;
            for (const item of shuffle(items)) {
                const index =
                    start +
                    Math.floor(Math.random() * (queue.length - start + 1));
                queue.splice(index, 0, { ...item });
            }
        }

        this.updateQueue();
    }

    async addListToQueueBottomAsync(media: TListMedia): Promise<void> {
        const isCurrent = this._captureQueueWork();
        const medias = await this.getListQueueItemsAsync(media);
        if (!isCurrent() || medias.length === 0) return;

        const queueableMedias = medias.filter((item) =>
            isQueueable(item.media)
        );
        if (queueableMedias.length === 0) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync(
                queueableMedias.map((item) => item.media),
                media.publicId,
                "END",
                queueableMedias
            );
            return;
        }

        const currentMaxId = this.sortedQueue.reduce(
            (max, item): number => Math.max(max, item.queueMediaId),
            0
        );

        const newItems = queueableMedias.map((item, index): QueueMediaItem => ({
            ...item,
            queueMediaId: currentMaxId + 1 + index,
        }));

        this.sortedQueue = [...this.sortedQueue, ...newItems];
        this.randomQueue = [...this.randomQueue, ...shuffle(newItems)];

        this.updateQueue();
    }

    async playCollection(
        publicId: string,
        startPublicId?: string,
        preview?: TPlayableMedia
    ): Promise<void> {
        const chartKey = chartKeyForCollection(publicId);
        if (chartKey)
            return this.playHomeCollectionAsync(
                chartKey,
                undefined,
                startPublicId
            );
        const isCurrent = this._beginPlaybackSelection();
        this._pendingSelectionAtom.set(preview);
        try {
            const payload = { startPublicId: startPublicId ?? null };
            const featuredIds = [
                "liked",
                "most-listened",
                "recent-mix",
                "last-month",
                "year-recap",
                "latest-downloads",
            ];
            const response = featuredIds.includes(publicId)
                ? await getRockIt().http.createFeaturedQueue(publicId, payload)
                : await getRockIt().http.createCollectionQueue(
                      publicId,
                      payload
                  );
            if (!isCurrent()) return;
            if (response.isNotOk()) {
                if (response.code === 0) {
                    const cached =
                        await getRockIt().http.resolveCollectionQueue(publicId);
                    if (!isCurrent()) return;
                    if (cached.isOk()) {
                        this.setMedia(
                            cached.result.queue.map((item) => item.media),
                            publicId,
                            true,
                            cached.result.queue
                        );
                        if (startPublicId) this.moveToMedia(startPublicId);
                        else this.setQueueMediaId();
                        getRockIt().mediaPlayerManager.play();
                        return;
                    }
                }
                getRockIt().notificationManager.notifyError(response.message);
                return;
            }
            if (!response.isOk()) return;
            const queue = response.result;
            void this.cacheCollectionQueueAsync(publicId, queue);
            this._applyQueueResponse(queue);
            if (queue.currentQueueMediaId !== null)
                this.setQueueMediaId(queue.currentQueueMediaId);
            getRockIt().mediaPlayerManager.play();
        } finally {
            if (isCurrent()) this._pendingSelectionAtom.set(undefined);
        }
    }

    protected async cacheCollectionQueueAsync(
        _publicId: string,
        _queue: QueueResponse
    ): Promise<void> {
        // Platforms may preserve the resolved queue for offline playback.
    }

    async playList(media: TListMedia): Promise<void> {
        await this.playCollection(media.publicId);
    }

    async getListMediasAsync(media: TListMedia): Promise<TPlayableMedia[]> {
        const items = await this.getListQueueItemsAsync(media);
        return [
            ...new Map(
                items.map((item) => [item.media.publicId, item.media])
            ).values(),
        ];
    }

    protected async getListQueueItemsAsync(
        media: TListMedia
    ): Promise<QueueMediaItem[]> {
        const isCurrent = this._captureQueueWork();
        const response = await getRockIt().http.resolveCollectionQueue(
            media.publicId
        );
        if (!isCurrent()) return [];
        if (!response.isOk()) {
            getRockIt().notificationManager.notifyError(response.message);
            return [];
        }
        return response.result.queue;
    }

    /** Move a loaded occurrence through the server without fetching other pages. */
    async reorderQueueItemsAsync(
        fromId: number,
        toId: number,
        placement?: "before" | "after"
    ): Promise<boolean> {
        const generation = this._queueGeneration;
        const lifecycle = this._lifecycleGeneration;
        const queueType = getRockIt().userManager.queueTypeAtom.get();
        const isCurrent = () =>
            generation === this._queueGeneration &&
            lifecycle === this._lifecycleGeneration &&
            queueType === getRockIt().userManager.queueTypeAtom.get();
        if (!isCurrent()) return false;
        const activeQueue =
            queueType === EQueueType.RANDOM
                ? this.randomQueue
                : this.sortedQueue;
        const moved = activeQueue.find((item) => item.queueMediaId === fromId);
        const target = activeQueue.find((item) => item.queueMediaId === toId);
        if (!moved || !target) return false;

        const indexKey =
            queueType === EQueueType.RANDOM ? "randomIndex" : "sortedIndex";

        if (!getRockIt().userManager.loggedInAtom.get()) {
            const from = this.queue.findIndex(
                (item) => item.queueMediaId === fromId
            );
            const to = this.queue.findIndex(
                (item) => item.queueMediaId === toId
            );
            if (from < 0 || to < 0) return false;
            const boundary = to + (placement === "after" ? 1 : 0);
            const destination = placement
                ? boundary - (from < boundary ? 1 : 0)
                : to;
            this._reorderLoadedQueue(from, destination);
            return true;
        }

        const sourceIndex = moved[indexKey];
        const targetIndex = target[indexKey];
        if (sourceIndex === undefined || targetIndex === undefined)
            return false;

        const boundary = targetIndex + (placement === "after" ? 1 : 0);
        const destinationIndex = placement
            ? boundary - (sourceIndex < boundary ? 1 : 0)
            : targetIndex;
        if (sourceIndex === destinationIndex) return true;

        const response = await getRockIt().http.moveQueueItem(
            moved.media.publicId,
            String(sourceIndex),
            {
                destinationIndex,
                queueType:
                    queueType === EQueueType.RANDOM ? "RANDOM" : "SORTED",
            }
        );
        if (response.isNotOk()) {
            getRockIt().notificationManager.notifyError(response.message);
            return false;
        }
        if (!isCurrent()) {
            void this._refreshQueueAsync(false);
            return false;
        }

        this._queueGeneration += 1;
        this._queuePageLoads.clear();
        const updateItem = (item: QueueMediaItem): QueueMediaItem => {
            const index = item[indexKey];
            if (index === undefined) return item;
            if (item.queueMediaId === fromId)
                return { ...item, [indexKey]: destinationIndex };
            if (
                sourceIndex < destinationIndex &&
                index > sourceIndex &&
                index <= destinationIndex
            )
                return { ...item, [indexKey]: index - 1 };
            if (
                sourceIndex > destinationIndex &&
                index >= destinationIndex &&
                index < sourceIndex
            )
                return { ...item, [indexKey]: index + 1 };
            return item;
        };
        for (const [offset, page] of this._queuePages)
            this._queuePages.set(offset, page.map(updateItem));
        this.sortedQueue = this.sortedQueue
            .map(updateItem)
            .sort((a, b) => (a.sortedIndex ?? 0) - (b.sortedIndex ?? 0));
        this.randomQueue = this.randomQueue
            .map(updateItem)
            .sort((a, b) => (a.randomIndex ?? 0) - (b.randomIndex ?? 0));
        this._queueAtom.set([
            ...(queueType === EQueueType.RANDOM
                ? this.randomQueue
                : this.sortedQueue),
        ]);
        this._sortedQueueAtom.set([...this.sortedQueue]);
        return true;
    }

    reorderQueue(fromIndex: number, toIndex: number): void {
        if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return;
        const queue = this.queue;
        const moved = queue[fromIndex];
        const target = queue[toIndex];
        if (moved && target)
            void this.reorderQueueItemsAsync(
                moved.queueMediaId,
                target.queueMediaId
            );
    }

    private _reorderLoadedQueue(fromIndex: number, toIndex: number): void {
        const queue = [...this.queue];
        if (
            !Number.isInteger(fromIndex) ||
            !Number.isInteger(toIndex) ||
            fromIndex < 0 ||
            fromIndex >= queue.length ||
            toIndex < 0 ||
            toIndex >= queue.length ||
            fromIndex === toIndex
        )
            return;
        const [moved] = queue.splice(fromIndex, 1);
        queue.splice(toIndex, 0, moved);
        if (getRockIt().userManager.queueTypeAtom.get() === EQueueType.RANDOM)
            this.randomQueue = queue;
        else this.sortedQueue = queue;
        // Cached pages must not restore the previous ordering on later updates.
        for (const [index, item] of this.sortedQueue.entries())
            item.sortedIndex = index;
        for (const [index, item] of this.randomQueue.entries())
            item.randomIndex = index;
        this.updateQueue();
    }

    async removeMediaFromQueue(media: TPlayableMedia): Promise<void> {
        const sortedIndex = this.sortedQueue.findIndex(
            (item): boolean => item.media.publicId === media.publicId
        );
        if (sortedIndex === -1) return;

        const removed = this.sortedQueue[sortedIndex];
        if (!getRockIt().userManager.loggedInAtom.get()) {
            this.sortedQueue = this.sortedQueue.filter(
                (item) => item.queueMediaId !== removed.queueMediaId
            );
            this.randomQueue = this.randomQueue.filter(
                (item) => item.queueMediaId !== removed.queueMediaId
            );
            this._queueTotalAtom.set(
                Math.max(0, this._queueTotalAtom.get() - 1)
            );
            this.updateQueue();
            return;
        }
        const queueGeneration = this._queueGeneration;
        const response = await getRockIt().http.removeQueueItem(
            media.publicId,
            String(removed.sortedIndex ?? sortedIndex)
        );
        if (response.isNotOk()) {
            getRockIt().notificationManager.notifyError(response.message);
            return;
        }
        if (queueGeneration !== this._queueGeneration) {
            void this._refreshQueueAsync(false);
            return;
        }
        this._queueGeneration += 1;
        this._queuePageLoads.clear();

        const currentQueueMediaId = this._currentQueueMediaIdAtom.get();
        const isCurrent = removed.queueMediaId === currentQueueMediaId;
        const removedSortedIndex = removed.sortedIndex ?? sortedIndex;
        const removedRandomIndex = removed.randomIndex ?? sortedIndex;

        this.sortedQueue = this.sortedQueue.filter(
            (item): boolean => item.queueMediaId !== removed.queueMediaId
        );
        this.randomQueue = this.randomQueue.filter(
            (item): boolean => item.queueMediaId !== removed.queueMediaId
        );
        for (const item of this.sortedQueue) {
            const itemSortedIndex = item.sortedIndex ?? -1;
            if (itemSortedIndex > removedSortedIndex)
                item.sortedIndex = itemSortedIndex - 1;
        }
        for (const item of this.randomQueue) {
            const itemRandomIndex = item.randomIndex ?? -1;
            if (itemRandomIndex > removedRandomIndex)
                item.randomIndex = itemRandomIndex - 1;
        }
        for (const [offset, page] of this._queuePages) {
            const updated = page.filter(
                (item): boolean => item.queueMediaId !== removed.queueMediaId
            );
            for (const item of updated) {
                const itemSortedIndex = item.sortedIndex ?? -1;
                const itemRandomIndex = item.randomIndex ?? -1;
                if (itemSortedIndex > removedSortedIndex)
                    item.sortedIndex = itemSortedIndex - 1;
                if (itemRandomIndex > removedRandomIndex)
                    item.randomIndex = itemRandomIndex - 1;
            }
            this._queuePages.set(offset, updated);
        }
        this._queueTotalAtom.set(Math.max(0, this._queueTotalAtom.get() - 1));

        if (isCurrent) {
            if (this.sortedQueue.length > 0) {
                const nextIndex = Math.min(
                    sortedIndex,
                    this.sortedQueue.length - 1
                );
                this._currentQueueMediaIdAtom.set(
                    this.sortedQueue[nextIndex].queueMediaId
                );
                this._currentMediaAtom.set(this.sortedQueue[nextIndex].media);
            } else {
                this._currentQueueMediaIdAtom.set(null);
                this._currentMediaAtom.set(undefined);
                getRockIt().mediaPlayerManager.pause();
            }
        }

        const queueType = getRockIt().userManager.queueTypeAtom.get();
        const queue =
            queueType === EQueueType.RANDOM
                ? this.randomQueue
                : this.sortedQueue;
        this._queueAtom.set([...queue]);
        this._sortedQueueAtom.set([...this.sortedQueue]);
        const currentMedia = queue.find(
            (item): boolean =>
                item.queueMediaId === this._currentQueueMediaIdAtom.get()
        );
        this._currentMediaAtom.set(currentMedia?.media);
        this._currentListAtom.set(currentMedia?.listPublicId ?? undefined);
        if (isCurrent) void this._refreshQueueAsync(true);
    }

    private _queueInsertWork: Promise<void> = Promise.resolve();

    /** Serialize server commands and refresh one page near current playback. */
    private async _insertQueueItemsAsync(
        medias: TPlayableMedia[],
        listPublicId: string,
        position: "TOP" | "NEXT" | "RANDOM" | "END",
        items?: QueueMediaItem[]
    ): Promise<void> {
        const lifecycle = this._lifecycleGeneration;
        const mediaPublicIds = medias
            .filter(isQueueable)
            .map((media) => media.publicId);
        if (!mediaPublicIds.length) return;
        const work = this._queueInsertWork.then(async (): Promise<void> => {
            if (lifecycle !== this._lifecycleGeneration || !this._serverQueue)
                return;
            const response = await getRockIt().http.insertQueueItems({
                mediaPublicIds,
                listPublicId,
                position,
                timeBounds:
                    items?.map((item) => ({
                        startTimeMs: item.startTimeMs ?? null,
                        endTimeMs: item.endTimeMs ?? null,
                    })) ?? null,
            });
            if (lifecycle !== this._lifecycleGeneration || !this._serverQueue)
                return;
            if (!response.isOk()) {
                getRockIt().notificationManager.notifyError(response.message);
                return;
            }
            // Invalidate pre-edit reads; accepted server changes are authoritative.
            this._queueGeneration += 1;
            this._queuePageLoads.clear();
            await this._refreshQueueAsync(false);
        });
        this._queueInsertWork = work.catch(() => undefined);
        await work;
    }

    async addMediaNext(media: TPlayableMedia): Promise<void> {
        if (!isQueueable(media)) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync([media], media.publicId, "NEXT");
            return;
        }

        const currentQueueMediaId = this._currentQueueMediaIdAtom.get();

        const currentSortedIndex = this.sortedQueue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );

        const currentMaxId = this.sortedQueue.reduce(
            (max, item): number => Math.max(max, item.queueMediaId),
            0
        );

        const newItem: QueueMediaItem = {
            media,
            listPublicId: media.publicId,
            queueMediaId: currentMaxId + 1,
        };

        const insertIndex =
            currentSortedIndex >= 0
                ? currentSortedIndex + 1
                : this.sortedQueue.length;

        this.sortedQueue.splice(insertIndex, 0, newItem);

        const currentRandomIndex = this.randomQueue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );
        const randomInsertIndex =
            currentRandomIndex >= 0
                ? currentRandomIndex + 1
                : this.randomQueue.length;
        this.randomQueue.splice(randomInsertIndex, 0, { ...newItem });

        this.updateQueue();
    }

    captureListeningQueue(): ListenTogetherQueueSnapshot {
        return {
            sorted: [...this.sortedQueue],
            random: [...this.randomQueue],
            currentQueueMediaId: this.currentQueueMediaId,
            time: getRockIt().mediaPlayerManager.currentTime,
            total: this._queueTotalAtom.get(),
            serverQueue: this._serverQueue,
            pages: [...this._queuePages].map(([offset, items]) => [
                offset,
                [...items],
            ]),
        };
    }

    restoreListeningQueue(snapshot: ListenTogetherQueueSnapshot): void {
        this._serverQueue = snapshot.serverQueue ?? false;
        this._synchronizeLocalQueue = true;
        this._queuePageType = getRockIt().userManager.queueTypeAtom.get();
        this._queueGeneration++;
        this._queuePageLoads.clear();
        this._queuePages = new Map(
            snapshot.pages?.length ? snapshot.pages : [[0, snapshot.sorted]]
        );
        this._queueTotalAtom.set(snapshot.total ?? snapshot.sorted.length);
        this.sortedQueue = [...snapshot.sorted];
        this.randomQueue = [...snapshot.random];
        this.updateQueue();
        if (
            snapshot.currentQueueMediaId !== null &&
            this.queue.some(
                (item) => item.queueMediaId === snapshot.currentQueueMediaId
            )
        )
            this.setQueueMediaId(snapshot.currentQueueMediaId);
        else this.clearCurrentMedia();
    }

    get usesServerQueue(): boolean {
        return this._serverQueue;
    }

    /** Changes when the queue is replaced, allowing pending loads to stop. */
    get queueIdentity(): object {
        return this.sortedQueue;
    }

    /** Append a batch with one state update and one WebSocket synchronization. */
    async appendMedias(
        medias: TPlayableMedia[],
        listPublicId: string
    ): Promise<void> {
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync(medias, listPublicId, "END");
            return;
        }
        let nextId =
            this.sortedQueue.reduce(
                (max, item) => Math.max(max, item.queueMediaId),
                -1
            ) + 1;
        const items = medias.filter(isQueueable).map((media) => ({
            media,
            listPublicId,
            queueMediaId: nextId++,
        }));
        if (!items.length) return;
        this.sortedQueue.push(...items);
        // Keep the played prefix and current song stable; mix only what is next.
        const currentIndex = this.randomQueue.findIndex(
            (item) => item.queueMediaId === this.currentQueueMediaId
        );
        const pendingStart = currentIndex + 1;
        const pending = [...this.randomQueue.slice(pendingStart), ...items];
        for (let i = pending.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pending[i], pending[j]] = [pending[j], pending[i]];
        }
        this.randomQueue.splice(
            pendingStart,
            this.randomQueue.length - pendingStart,
            ...pending
        );
        this.updateQueue();
    }

    async addMediaToEnd(media: TPlayableMedia): Promise<void> {
        if (!isQueueable(media)) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync([media], media.publicId, "END");
            return;
        }

        const currentMaxId = this.sortedQueue.reduce(
            (max, item): number => Math.max(max, item.queueMediaId),
            0
        );

        const newItem: QueueMediaItem = {
            media,
            listPublicId: media.publicId,
            queueMediaId: currentMaxId + 1,
        };

        this.sortedQueue.push(newItem);
        this.randomQueue.push({ ...newItem });

        this.updateQueue();
    }

    async addMediaRandom(media: TPlayableMedia): Promise<void> {
        if (!isQueueable(media)) return;
        if (this._serverQueue && getRockIt().userManager.loggedInAtom.get()) {
            await this._insertQueueItemsAsync(
                [media],
                media.publicId,
                "RANDOM"
            );
            return;
        }

        const currentQueueMediaId = this._currentQueueMediaIdAtom.get();

        const currentSortedIndex = this.sortedQueue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );

        const currentMaxId = this.sortedQueue.reduce(
            (max, item): number => Math.max(max, item.queueMediaId),
            0
        );

        const newItem: QueueMediaItem = {
            media,
            listPublicId: media.publicId,
            queueMediaId: currentMaxId + 1,
        };

        const sortedStart =
            currentSortedIndex >= 0
                ? currentSortedIndex + 1
                : this.sortedQueue.length;
        const sortedInsertIndex =
            sortedStart +
            Math.floor(
                Math.random() * (this.sortedQueue.length - sortedStart + 1)
            );
        this.sortedQueue.splice(sortedInsertIndex, 0, newItem);

        const currentRandomIndex = this.randomQueue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );
        const randomStart =
            currentRandomIndex >= 0
                ? currentRandomIndex + 1
                : this.randomQueue.length;
        const randomInsertIndex =
            randomStart +
            Math.floor(
                Math.random() * (this.randomQueue.length - randomStart + 1)
            );
        this.randomQueue.splice(randomInsertIndex, 0, { ...newItem });

        this.updateQueue();
    }

    peekNextQueueItem(): QueueMediaItem | undefined {
        const currentQueueMediaId = this.currentQueueMediaId;
        const queue = this.queue;
        if (queue.length === 0) return undefined;

        const currentIndex = queue.findIndex(
            (item): boolean => item.queueMediaId === currentQueueMediaId
        );
        for (let offset = 1; offset <= queue.length; offset++) {
            const nextIndex =
                (currentIndex + offset + queue.length) % queue.length;
            const candidate = queue[nextIndex];
            if (isStation(candidate.media) || candidate.media.downloaded)
                return candidate;
        }
        return undefined;
    }

    // #endregion: Methods

    // #region: Getters

    get currentQueueItem(): QueueMediaItem | undefined {
        return this.queue.find(
            (item) => item.queueMediaId === this.currentQueueMediaId
        );
    }

    get hasCurrentTimeBounds(): boolean {
        const item = this.currentQueueItem;
        return item?.startTimeMs != null || item?.endTimeMs != null;
    }

    get currentMediaAtom(): ReadonlyAtom<TPlayableMedia | undefined> {
        return this._currentMediaAtom.getReadonlyAtom();
    }

    get currentMedia(): TPlayableMedia | undefined {
        return this._currentMediaAtom.get();
    }

    get currentListAtom(): ReadonlyAtom<string | undefined> {
        return this._currentListAtom.getReadonlyAtom();
    }

    get currentList(): string | undefined {
        return this._currentListAtom.get();
    }

    get queueAtom(): ReadonlyArrayAtom<QueueMediaItem> {
        return this._queueAtom.getReadonlyAtom();
    }

    get queueTotalCount(): number {
        return this._queueTotalAtom.get();
    }

    get hasNextQueuePage(): boolean {
        return this._getNextQueueOffset() < this._queueTotalAtom.get();
    }

    get hasPreviousQueuePage(): boolean {
        const firstOffset = Math.min(...this._queuePages.keys());
        return Number.isFinite(firstOffset) && firstOffset > 0;
    }

    get sortedQueueAtom(): ReadonlyArrayAtom<QueueMediaItem> {
        return this._sortedQueueAtom.getReadonlyAtom();
    }

    get queue(): QueueMediaItem[] {
        return this._queueAtom.get();
    }

    get currentQueueMediaIdAtom(): ReadonlyAtom<number | null> {
        return this._currentQueueMediaIdAtom.getReadonlyAtom();
    }

    get currentQueueMediaId(): number | null {
        return this._currentQueueMediaIdAtom.get();
    }

    get lastNavigationDirection(): 1 | -1 {
        return this._lastNavigationDirection;
    }

    get autoplayAtom(): ReadonlyArrayAtom<TQueueMedia> {
        return this._autoplayAtom.getReadonlyAtom();
    }

    get autoplay(): TQueueMedia[] {
        return this._autoplayAtom.get();
    }

    // #endregion: Getters

    // #region: Autoplay

    /** Explicit selection: a missing song plays while it is being downloaded,
     * a missing video is only downloaded. Never a side effect of rendering. */
    async playRecommendedMediaAsync(
        song: TDownloadableMedia,
        songs: TQueueMedia[] = [song],
        options?: { preserveOrder: boolean }
    ): Promise<void> {
        const isCurrent = this._beginPlaybackSelection();
        if (
            this.currentMedia?.publicId === song.publicId &&
            getRockIt().mediaPlayerManager.playingAtom.get()
        ) {
            getRockIt().mediaPlayerManager.pause();
            return;
        }
        this._pendingSelectionAtom.set(song);
        try {
            const fresh =
                song.type === "video"
                    ? await getRockIt().http.getVideoAsync(song.publicId)
                    : await getRockIt().http.getSong(song.publicId);
            if (!isCurrent()) return;
            if (!fresh.isOk()) {
                getRockIt().notificationManager.notifyError(fresh.message);
                return;
            }
            let playable = fresh.result;
            if (!playable.downloaded && playable.type === "song") {
                const live = await this._startLiveSongAsync(
                    playable,
                    isCurrent
                );
                if (!live) return;
                playable = live;
            }
            if (!playable.downloaded) {
                // A video's picture and sound are only joined at the end.
                const started = await getRockIt().http.startDownload({
                    replaceExisting: false,
                    ids: [song.publicId],
                    title: song.name,
                });
                if (!isCurrent()) return;
                if (started.isOk())
                    getRockIt().notificationManager.notifyInfo(
                        getRockIt().vocabularyManager.vocabulary
                            .DOWNLOAD_STARTED
                    );
                else
                    getRockIt().notificationManager.notifyError(
                        started.message
                    );
                return;
            }
            this.setMedia(
                songs
                    .map((entry) =>
                        entry.publicId === song.publicId ? playable : entry
                    )
                    .filter((entry) => isStation(entry) || entry.downloaded),
                "recommendations",
                true,
                undefined,
                options
            );
            this.moveToMedia(song.publicId);
            getRockIt().mediaPlayerManager.play();
        } finally {
            if (isCurrent()) this._pendingSelectionAtom.set(undefined);
        }
    }

    /** Download a song and return it as soon as its first seconds can be heard. */
    private async _startLiveSongAsync(
        song: BaseSongWithAlbumResponse,
        isCurrent: () => boolean
    ): Promise<BaseSongWithAlbumResponse | undefined> {
        const { http, notificationManager, vocabularyManager } = getRockIt();
        const started = await http.startStream({
            mediaPublicId: song.publicId,
        });
        if (!isCurrent()) return undefined;
        if (!started.isOk()) {
            notificationManager.notifyError(started.message);
            return undefined;
        }
        notificationManager.notifyInfo(
            vocabularyManager.vocabulary.DOWNLOAD_STARTED
        );
        const { downloadPublicId } = started.result;
        const deadline = Date.now() + LIVE_START_TIMEOUT_MS;
        while (Date.now() < deadline) {
            // The server answers when the audio is ready or after a few seconds.
            const stream = await http.waitForStream(downloadPublicId);
            if (!isCurrent()) return undefined;
            if (!stream.isOk() || stream.result.status === "failed") break;
            if (stream.result.status === "preparing") continue;
            return {
                ...song,
                downloaded: true,
                audioUrl: getLiveStreamUrl(downloadPublicId),
            };
        }
        notificationManager.notifyError(
            vocabularyManager.vocabulary.ERROR_STARTING_DOWNLOAD
        );
        return undefined;
    }

    // Hover, direct play and navigation share the same request within a session.
    private readonly chartRequests = new Map<
        string,
        {
            account: string | undefined;
            expires: number;
            request: ReturnType<
                ReturnType<typeof getRockIt>["http"]["getSpotifyChart"]
            >;
        }
    >();

    loadSpotifyChart(key: string, retry = false) {
        const { http, userManager } = getRockIt();
        const account = userManager.sessionAtom.get()?.username;
        const cached = this.chartRequests.get(key);
        if (
            cached &&
            cached.account === account &&
            (cached.expires === Infinity ||
                (!retry && cached.expires > Date.now()))
        )
            return cached.request;
        const entry = {
            account,
            expires: Infinity,
            request: http.getSpotifyChart(key),
        };
        this.chartRequests.set(key, entry);
        void entry.request.then(
            (response) => {
                entry.expires =
                    Date.now() +
                    (response.isOk() && response.result.tracks.length
                        ? 30000
                        : 10000);
            },
            () => {
                entry.expires = Date.now() + 10000;
            }
        );
        return entry.request;
    }

    async playHomeCollectionAsync(
        key: string,
        tracks?: AutoplayRecommendation[],
        startPublicId?: string
    ): Promise<void> {
        if (tracks) return this.playHomeMixAsync(tracks);
        const current = this._beginPlaybackSelection();
        const { notificationManager, vocabularyManager } = getRockIt();
        const response = await this.loadSpotifyChart(key).catch(
            () => undefined
        );
        if (!response) {
            if (current())
                notificationManager.notifyError(
                    vocabularyManager.vocabulary.HOME_CHART_UNAVAILABLE
                );
            return;
        }
        if (!current()) return;
        if (!response.isOk()) {
            notificationManager.notifyError(response.message);
            return;
        }
        const selected = startPublicId
            ? response.result.tracks.find(
                  (track) => track.publicId === startPublicId
              )
            : undefined;
        if (startPublicId && !selected) return;
        await this.playSpotifyChartAsync(response.result, selected);
    }

    async playSpotifyChartAsync(
        chart: SpotifyChartResponse,
        selected?: BaseSearchResultsItem
    ): Promise<void> {
        const byId = new Map(chart.songs.map((song) => [song.publicId, song]));
        const queue = chart.tracks.flatMap((track) => {
            const song = track.publicId ? byId.get(track.publicId) : undefined;
            return song ? [song] : [];
        });
        const first = selected ? byId.get(selected.publicId ?? "") : queue[0];
        if (first) {
            await this.playRecommendedMediaAsync(first, queue, {
                preserveOrder: true,
            });
            return;
        }

        const track = selected ?? chart.tracks[0];
        if (!track || this._chartDownloadRequests.has(track.providerUrl))
            return;
        const { http, notificationManager, vocabularyManager } = getRockIt();
        const generation = this._lifecycleGeneration;
        this._chartDownloadRequests.add(track.providerUrl);
        try {
            const started = await http.startDownloadFromUrl({
                url: track.providerUrl,
                addToLibrary: false,
                addToPlaylist: false,
                playlistPublicId: null,
            });
            if (generation !== this._lifecycleGeneration) return;
            if (started.isOk()) {
                notificationManager.notifyInfo(
                    vocabularyManager.vocabulary.DOWNLOAD_STARTED
                );
            } else {
                notificationManager.notifyError(started.message);
            }
        } finally {
            this._chartDownloadRequests.delete(track.providerUrl);
        }
    }

    async playHomeMixAsync(
        entries: AutoplayRecommendation[],
        selected?: AutoplayRecommendation
    ): Promise<void> {
        if (selected && !getHomeMixTrack(selected).downloaded) {
            if (selected.kind === "song") {
                await this.playRecommendedMediaAsync(selected.song);
            } else {
                await this.playAutoplayRecommendationAsync(selected);
            }
            return;
        }

        const isCurrent = this._beginPlaybackSelection();
        const ready = await Promise.all(
            entries.map(async (entry) => {
                if (entry.kind === "song")
                    return entry.song.downloaded ? entry.song : undefined;
                if (!entry.item.downloaded || !entry.item.publicId)
                    return undefined;
                const song = await getRockIt().http.getSong(
                    entry.item.publicId
                );
                return song.isOk() && song.result.downloaded
                    ? song.result
                    : undefined;
            })
        );
        if (!isCurrent()) return;
        const queue = ready.filter((song) => song !== undefined);
        const first = selected ? ready[entries.indexOf(selected)] : queue[0];
        if (first) await this.playRecommendedMediaAsync(first, queue);
        else if (selected) await this.playAutoplayRecommendationAsync(selected);
    }

    async playAutoplayRecommendationAsync(
        item: AutoplayRecommendation
    ): Promise<void> {
        const isCurrent = this._captureQueueWork();
        const media = item.kind === "song" ? item.song : item.item;
        if (media.publicId && (item.kind === "song" || media.downloaded)) {
            const fresh = await getRockIt().http.getSong(media.publicId);
            if (!isCurrent()) return;
            if (!fresh.isOk()) {
                getRockIt().notificationManager.notifyError(fresh.message);
                return;
            }
            if (!fresh.result.downloaded) {
                const started = await getRockIt().http.startDownload({
                    replaceExisting: false,
                    ids: [media.publicId],
                    title: media.name,
                });
                if (!isCurrent()) return;
                if (started.isOk())
                    getRockIt().notificationManager.notifyInfo(
                        getRockIt().vocabularyManager.vocabulary
                            .DOWNLOAD_STARTED
                    );
                else
                    getRockIt().notificationManager.notifyError(
                        started.message
                    );
                return;
            }
            if (
                !this.queue.some(
                    (entry) => entry.media.publicId === fresh.result.publicId
                )
            )
                await this.addMediaNext(fresh.result);
            this._setRecommendations(this._autoplayRecommendationsAtom.get());
            return;
        }
        const started = await getRockIt().http.startDownloadFromSearch({
            artistName: media.artists[0]?.name ?? "",
            trackName: media.name,
            addToLibrary: true,
            addToPlaylist: false,
            playlistPublicId: null,
        });
        if (!isCurrent()) return;
        if (started.isOk())
            getRockIt().notificationManager.notifyInfo(
                getRockIt().vocabularyManager.vocabulary.DOWNLOAD_STARTED
            );
        else getRockIt().notificationManager.notifyError(started.message);
    }

    get autoplayLoadingAtom(): ReadonlyAtom<boolean> {
        return this._autoplayLoadingAtom.getReadonlyAtom();
    }

    get autoplayRecommendationsAtom(): ReadonlyArrayAtom<AutoplayRecommendation> {
        return this._autoplayRecommendationsAtom.getReadonlyAtom();
    }

    protected _setRecommendations(items: AutoplayRecommendation[]): void {
        const queued = new Set(this.queue.map((entry) => entry.media.publicId));
        const filtered = items.filter((entry) =>
            entry.kind === "song"
                ? !queued.has(entry.song.publicId)
                : !entry.item.publicId || !queued.has(entry.item.publicId)
        );
        this._autoplayRecommendationsAtom.set(filtered);
        this._autoplayAtom.set(
            filtered.flatMap((entry) =>
                entry.kind === "song" ? [entry.song] : []
            )
        );
    }

    async loadAutoplaySuggestionsAsync(): Promise<void> {
        const generation = this._lifecycleGeneration;
        const current = this.currentMedia;
        if (!current || isStation(current)) {
            this._setRecommendations([]);
            this._autoplaySeedPublicId = undefined;
            return;
        }
        const seed = this.queue.at(-1)?.media ?? current;
        const identity = this.queueIdentity;
        if (
            this._autoplaySeedPublicId === seed.publicId &&
            this._autoplayQueueIdentity === identity
        ) {
            if (this._autoplayLoading) await this._autoplayLoading;
            return;
        }
        this._autoplaySeedPublicId = seed.publicId;
        this._autoplayQueueIdentity = identity;
        this._autoplayLoadingAtom.set(true);
        this._setRecommendations([]);
        const loading = (async (): Promise<void> => {
            const response = await getRockIt().http.getRelatedSongs(
                seed.publicId,
                20,
                true
            );
            if (
                generation !== this._lifecycleGeneration ||
                this.queueIdentity !== identity ||
                this._autoplaySeedPublicId !== seed.publicId ||
                this.queue.at(-1)?.media.publicId !== seed.publicId
            )
                return;
            if (!response.isOk()) {
                this._autoplaySeedPublicId = undefined;
                return;
            }
            this._setRecommendations(
                buildRecommendationQueue(
                    response.result,
                    new Set(this.queue.map((entry) => entry.media.publicId))
                )
            );
        })();
        this._autoplayLoading = loading;
        try {
            await loading;
        } finally {
            if (this._autoplayLoading === loading) {
                this._autoplayLoading = undefined;
                this._autoplayLoadingAtom.set(false);
            }
        }
    }

    protected _canPrepareAutoplay(): boolean {
        const player = getRockIt().mediaPlayerManager;
        const media = this.currentMedia;
        return (
            this._init &&
            !!media &&
            player.playingAtom.get() &&
            player.isPlaybackOwner &&
            getRockIt().userManager.repeatModeAtom.get() === ERepeatMode.OFF &&
            this._isNearQueueEnd() &&
            !isStation(media)
        );
    }

    protected _scheduleAutoplayLoad(): void {
        if (this._autoplayPrepareTimer)
            clearTimeout(this._autoplayPrepareTimer);
        this._autoplayPrepareTimer = undefined;
        if (!this._canPrepareAutoplay() || this._autoplayLoadTimer) return;
        const generation = this._lifecycleGeneration;
        this._autoplayLoadTimer = setTimeout((): void => {
            if (generation !== this._lifecycleGeneration) return;
            this._autoplayLoadTimer = undefined;
            void this.prepareAutoplayAsync();
        }, AUTOPLAY_LOAD_DELAY_MS);
    }

    protected _isNearQueueEnd(): boolean {
        const item = this.queue.find(
            (item) => item.queueMediaId === this.currentQueueMediaId
        );
        if (!item) return false;
        const index =
            getRockIt().userManager.queueType === EQueueType.RANDOM
                ? (item.randomIndex ?? -1)
                : (item.sortedIndex ?? -1);
        return (
            index >= 0 &&
            index >= this._queueTotalAtom.get() - AUTOPLAY_NEAR_END_OFFSET
        );
    }

    /** Only the active playback owner may request preparation. Each request
     * refreshes file state; the server owns global admission and deduplication. */
    async prepareAutoplayAsync(): Promise<void> {
        if (!this._canPrepareAutoplay() || this._autoplayPreparing) return;
        const generation = this._lifecycleGeneration;
        this._autoplayPreparing = true;
        const currentId = this.currentQueueMediaId;
        const identity = this.queueIdentity;
        try {
            await this.loadAutoplaySuggestionsAsync();
            if (
                !this._canPrepareAutoplay() ||
                generation !== this._lifecycleGeneration ||
                this.queueIdentity !== identity ||
                currentId !== this.currentQueueMediaId
            )
                return;
            const currentItem = this.queue.find(
                (item) => item.queueMediaId === currentId
            );
            const index = currentItem
                ? getRockIt().userManager.queueType === EQueueType.RANDOM
                    ? (currentItem.randomIndex ?? -1)
                    : (currentItem.sortedIndex ?? -1)
                : -1;
            const count = recommendationWindowSize(
                this._queueTotalAtom.get() - index - 1
            );
            const window = this._autoplayRecommendationsAtom
                .get()
                .slice(0, count);
            if (window.length === 0) return;
            const response = await getRockIt().http.prepareRecommendations({
                publicIds: window.flatMap((item) =>
                    item.kind === "song" ? [item.song.publicId] : []
                ),
                discover: window.flatMap((item) =>
                    item.kind === "discover"
                        ? [
                              {
                                  artist: item.item.artists[0]?.name ?? "",
                                  track: item.item.name,
                              },
                          ]
                        : []
                ),
            });
            if (
                !response.isOk() ||
                generation !== this._lifecycleGeneration ||
                this.queueIdentity !== identity ||
                currentId !== this.currentQueueMediaId
            )
                return;
            this._setRecommendations(
                this._autoplayRecommendationsAtom.get().map((item) => {
                    if (item.kind === "song") {
                        const fresh = response.result.songs.find(
                            (song) => song.publicId === item.song.publicId
                        );
                        return fresh ? { kind: "song", song: fresh } : item;
                    }
                    const resolved = response.result.discover.find(
                        (entry) =>
                            entry.name === item.item.name &&
                            entry.artists[0]?.name ===
                                item.item.artists[0]?.name
                    );
                    const song = response.result.songs.find(
                        (entry) => entry.publicId === resolved?.publicId
                    );
                    return song ? { kind: "song", song } : item;
                })
            );
        } finally {
            if (generation === this._lifecycleGeneration) {
                this._autoplayPreparing = false;
            }
            if (
                generation === this._lifecycleGeneration &&
                this._canPrepareAutoplay()
            ) {
                this._autoplayPrepareTimer = setTimeout((): void => {
                    if (generation !== this._lifecycleGeneration) return;
                    this._autoplayPrepareTimer = undefined;
                    void this.prepareAutoplayAsync();
                }, 15000);
            }
        }
    }

    /** Append one ready song at a time. Pending/failed downloads never block
     * an already playable local fallback, and the original queue stays intact. */
    async startAutoplayAsync(): Promise<boolean> {
        if (getRockIt().userManager.repeatModeAtom.get() !== ERepeatMode.OFF)
            return false;
        const generation = this._lifecycleGeneration;
        const currentId = this.currentQueueMediaId;
        const identity = this.queueIdentity;
        const wasPlaying = getRockIt().mediaPlayerManager.playingAtom.get();
        await this.loadAutoplaySuggestionsAsync();
        if (
            generation !== this._lifecycleGeneration ||
            this.queueIdentity !== identity ||
            currentId !== this.currentQueueMediaId ||
            (wasPlaying && !getRockIt().mediaPlayerManager.playingAtom.get()) ||
            getRockIt().userManager.repeatModeAtom.get() !== ERepeatMode.OFF
        )
            return false;
        const items = this._autoplayRecommendationsAtom.get();
        const queued = new Set(this.queue.map((item) => item.media.publicId));
        const next = items.find(
            (item) =>
                item.kind === "song" &&
                item.song.downloaded &&
                !queued.has(item.song.publicId)
        );
        if (!next || next.kind !== "song") return false;
        await this.addMediaToEnd(next.song);
        if (
            generation !== this._lifecycleGeneration ||
            currentId !== this.currentQueueMediaId
        )
            return false;
        const appended = this.sortedQueue.find(
            (item) => item.media.publicId === next.song.publicId
        );
        if (!appended) return false;
        this._setRecommendations(items.filter((item) => item !== next));
        // Reuse the remaining recommendations instead of replacing them after
        // every track. Refill once the current batch has been consumed.
        this._autoplaySeedPublicId = this.queue.at(-1)?.media.publicId;
        if (this._autoplayRecommendationsAtom.get().length < 3)
            this._autoplaySeedPublicId = undefined;
        this.setQueueMediaId(appended.queueMediaId, 1);
        this._sendCurrentQueue();
        return true;
    }

    // #endregion: Autoplay
}
