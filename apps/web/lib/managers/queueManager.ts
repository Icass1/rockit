import type { QueueResponse } from "@/dto";
import { BaseQueueManager } from "@/managers/baseQueueManager";
import type { QueueRequest } from "@/models/types/queueRequest";
import { rockIt } from "@/lib/rockit/rockIt";
import { createAtom, type ReadonlyAtom } from "@/lib/store";

/**
 * Shared queue orchestration with browser caching for offline collection playback.
 */
export class QueueManager extends BaseQueueManager {
    private _readyAtom = createAtom(false);

    get readyAtom(): ReadonlyAtom<boolean> {
        return this._readyAtom.getReadonlyAtom();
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
