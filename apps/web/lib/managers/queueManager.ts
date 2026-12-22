import type { QueueResponse } from "@/dto";
import { BaseQueueManager } from "@/managers/baseQueueManager";
import { EQueueType } from "@/models/enums/queueType";
import type { QueueRequest } from "@/models/types/queueRequest";
import { rockIt } from "@/lib/rockit/rockIt";
import { createAtom, type ReadonlyAtom } from "@/lib/store";

/** How much of a long queue a snapshot keeps. */
const SNAPSHOT_BEFORE = 10;
const SNAPSHOT_ITEMS = 50;

/**
 * Shared queue orchestration with browser caching for offline collection playback.
 */
export class QueueManager extends BaseQueueManager {
    private _readyAtom = createAtom(false);

    get readyAtom(): ReadonlyAtom<boolean> {
        return this._readyAtom.getReadonlyAtom();
    }

    /**
     * The songs around the current one as a queue of their own, to show at the
     * next start until the server's queue is loaded; undefined before there is one.
     */
    snapshot(): QueueResponse | undefined {
        if (!this._readyAtom.get()) return undefined;
        const items = this._queueAtom.get();
        const currentId = this._currentQueueMediaIdAtom.get();
        const current = items.findIndex(
            (item) => item.queueMediaId === currentId
        );
        const start = Math.max(0, current - SNAPSHOT_BEFORE);
        const shown = items.slice(start, start + SNAPSHOT_ITEMS);
        return {
            queue: shown.map((item, index) => ({
                queueMediaId: item.queueMediaId,
                listPublicId: item.listPublicId,
                media: item.media,
                bookmarkName: item.bookmarkName ?? null,
                startTimeMs: item.startTimeMs ?? null,
                endTimeMs: item.endTimeMs ?? null,
                sortedIndex: index,
                randomIndex: index,
            })),
            currentQueueMediaId: currentId,
            queueType:
                rockIt.userManager.queueTypeAtom.get() === EQueueType.RANDOM
                    ? "RANDOM"
                    : "SORTED",
            offset: 0,
            total: shown.length,
        };
    }

    protected override _applyQueueResponse(
        queue: QueueResponse,
        updateCurrentMedia = true
    ): void {
        super._applyQueueResponse(queue, updateCurrentMedia);
        this._readyAtom.set(true);
    }

    protected override async _refreshQueueAsync(
        updateCurrentMedia = true
    ): Promise<boolean> {
        if (!rockIt.userManager.loggedInAtom.get()) {
            this._readyAtom.set(true);
            return true;
        }
        return super._refreshQueueAsync(updateCurrentMedia);
    }

    /** A public page may start a queue before the app has started. */
    override async startQueue(request: QueueRequest): Promise<void> {
        if (!this._init) {
            await rockIt.init();
            await this.init();
        }
        return super.startQueue(request);
    }

    override async loadAutoplaySuggestionsAsync(): Promise<void> {
        if (rockIt.userManager.loggedInAtom.get())
            await super.loadAutoplaySuggestionsAsync();
    }

    override updateQueue(shuffleRandom?: boolean): void {
        super.updateQueue(shuffleRandom);
        this._readyAtom.set(true);
        // Appends can change the next random item while the current one plays.
        // The player deduplicates requests for an already prepared source.
        if (rockIt.mediaPlayerManager.playingAtom.get())
            void rockIt.mediaPlayerManager.preloadNextTrack();
    }

    override reset(): void {
        super.reset();
        this._readyAtom.set(false);
    }
}
