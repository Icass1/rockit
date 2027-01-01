import { loudnessNormalizationFactor } from "@/audio/loudnessNormalization";
import { resolveNextOnEnd, resolveOnMediaError } from "@/audio/queueLogic";
import { getRockIt } from "@/rockit/rockitRef";
import { getLiveStreamId, getLiveStreamUrl } from "@/utils/liveStream";
import { EQueueAction } from "@/models/enums/queueAction";
import { ERepeatMode } from "@/models/enums/repeatMode";
import type { PlaybackPosition } from "@/models/interfaces/playbackPosition";
import {
    getMediaAudioUrl,
    getMediaDuration,
    getMediaVideoUrl,
    isDownloadable,
    isVideo,
    type TPlayableMedia,
} from "@/models/types/media";
import {
    EWebSocketMessage,
    type WebSocketMessageHandler,
} from "@/models/types/webSocketMessages";
import {
    createArrayAtom,
    createAtom,
    type ReadonlyArrayAtom,
    type ReadonlyAtom,
} from "@/lib/store";

const WS_TIME_SYNC_INTERVAL_MS = 1000;
const MEDIA_ERROR_SKIP_DELAY_MS = 60_000;
/** A download that cannot start will not recover by waiting for the connection. */
const DOWNLOAD_ERROR_SKIP_DELAY_MS = 3_000;
/** When no audio has arrived by then, move on; the download itself continues. */
const LIVE_START_TIMEOUT_MS = 120_000;

export type TMediaKind = "audio" | "video";

function isMissing(media: TPlayableMedia): boolean {
    return isDownloadable(media) && !media.downloaded;
}

/**
 * Shared media-player orchestration ported from the canonical web
 * implementation. All high-level logic (play/pause, seek, bookmark autoskip,
 * end/error resolution, WebSocket sync) lives here. Platforms override only the
 * low-level `*Native*` primitives and the URI resolution seam.
 *
 * Playback status flows back into the base through the `onNative*` handlers,
 * which the subclass wires up from its element/engine listeners.
 */
export abstract class BaseMediaPlayerManager {
    protected _playingAtom = createAtom<boolean>(false);
    protected _loadingAtom = createAtom<boolean>(false);
    protected _currentTimeAtom = createAtom<number>(0);
    private _playbackPositionAtom = createAtom<PlaybackPosition | undefined>(
        undefined
    );
    protected _volumeAtom = createAtom<number>(1);
    protected _crossFadeAtom = createAtom<number>(0);
    protected _triggeredBookmarkPublicIdsAtom = createArrayAtom<string>([]);

    // When enabled, videos that expose an audio source play through the audio
    // deck only (no picture). Persisted as a user preference across tracks.
    protected _audioOnlyAtom = createAtom<boolean>(false);

    protected _muted = false;
    protected _mutePreviousVolume?: number;
    protected _lastWsSyncTime = 0;
    protected _isSeeking = false;
    protected _seekFrom = 0;
    protected _lastTime = 0;
    // Playback cannot cross a bookmark at 0 because it starts there, and
    // players may start past 0 (crossfade intro, trimmed silence) or receive
    // the bookmarks late. While set, an autoskip bookmark at the start of the
    // media is applied on the next time update.
    protected _startBookmarkPending = false;
    protected _playbackId = "";
    protected _playbackMediaId = "";
    protected _playbackQueueId: number | null = null;
    protected _syncOwner = false;
    private _playbackConfirmed = false;
    private _pendingPlaybackId?: string;
    protected _playRequested = false;
    private _hasRemotePlayback = false;
    protected _loadingPlayback = false;
    private _mediaLoadPromise?: Promise<void>;
    private _workGeneration = 0;
    private _loadRequest = 0;
    private _endedPlaybackId?: string;
    private _pendingMediaResume?: () => Promise<boolean>;
    private _resumeMediaAfterRestart = false;
    private _errorTimer?: ReturnType<typeof setTimeout>;
    private _errorRequest = 0;
    private _init = false;
    private _synchronizationGeneration = 0;
    private _synchronizationCleanup?: () => void;
    private _failedQueueItems = new Set<number>();
    private _failedQueueIdentity?: object;

    // Tracks what is currently loaded per kind so we can dedup reloads without
    // reading a platform-specific `.src`.
    protected _loadedAudioUri?: string;
    protected _loadedVideoUri?: string;
    // The live source that was loaded again after its download had finished.
    private _completeStreamId?: string;
    private _liveSeekRequest = 0;
    // The video whose sound is playing while its picture is still being downloaded.
    private _soundOnlyVideoId?: string;
    private _preparedMediaId?: string;
    // Ends the wait for a download as soon as something else is played.
    private _abandonLiveWait?: () => void;

    // ===== Platform primitives (subclass overrides — throw by default) =====

    protected loadNativeSource(
        _kind: TMediaKind,
        _uri: string
    ): void | Promise<void> {
        throw new Error("Not implemented: loadNativeSource");
    }
    protected clearNativeSource(_kind: TMediaKind): void {
        throw new Error("Not implemented: clearNativeSource");
    }
    protected playNative(_kind: TMediaKind): void {
        throw new Error("Not implemented: playNative");
    }
    protected pauseNative(_kind: TMediaKind): void {
        throw new Error("Not implemented: pauseNative");
    }
    protected seekNative(_kind: TMediaKind, _sec: number): void {
        throw new Error("Not implemented: seekNative");
    }
    /** Platforms can validate against the loaded resource instead of catalog metadata. */
    protected getPlaybackDuration(media: TPlayableMedia): number | undefined {
        return getMediaDuration(media);
    }

    protected getNativePosition(_kind: TMediaKind): number {
        throw new Error("Not implemented: getNativePosition");
    }
    /**
     * Apply the user's volume. Platforms multiply it by `normalizationFactor`
     * of the media each element plays; `getNativeVolume` returns the user's value.
     */
    protected setNativeVolume(_kind: TMediaKind, _vol: number): void {
        throw new Error("Not implemented: setNativeVolume");
    }
    protected getNativeVolume(_kind: TMediaKind): number {
        throw new Error("Not implemented: getNativeVolume");
    }
    protected isNativePaused(_kind: TMediaKind): boolean {
        throw new Error("Not implemented: isNativePaused");
    }

    /**
     * Resolve the playable URI for a media. Default returns the network URL;
     * mobile overrides for local-file → cache → remote resolution.
     */
    protected async resolveMediaUriAsync(
        media: TPlayableMedia,
        kind: TMediaKind
    ): Promise<string | undefined> {
        return kind === "video"
            ? getMediaVideoUrl(media)
            : getMediaAudioUrl(media);
    }

    /** Optional post-load hook (e.g. seed cache). No-op by default. */
    protected afterMediaLoadedAsync(
        _media: TPlayableMedia,
        _kind: TMediaKind,
        _resolvedUri: string
    ): Promise<void> {
        return Promise.resolve();
    }

    // ===== Native → base status handlers (subclass calls these) =====

    protected onNativePlaying = (): void => {
        if (this._loadingPlayback) return;
        if (
            !this._syncOwner ||
            (!this._playbackConfirmed &&
                getRockIt().webSocketManager.isConnected)
        ) {
            this.pause();
            return;
        }
        this._failedQueueItems.clear();
        this._playingAtom.set(true);
        this._prepareNextDownload();
        this._onPlayingStarted();
    };
    protected onNativePaused = (): void => this._playingAtom.set(false);
    protected onNativeLoadStart = (): void => this._loadingAtom.set(true);
    protected onNativeLoaded = (): void => this._loadingAtom.set(false);
    protected onNativeTimeUpdate = (sec: number): void =>
        this._handleTimeUpdate(sec);
    protected onNativeEnded = (): void => this._handleEnded();
    protected onNativeError = (err?: unknown): void => {
        console.error("MediaPlayerManager: media error", err);
        this._handleMediaError();
    };

    protected _onPlayingStarted(): void {}

    /** Platforms may retain an outgoing deck during an automatic handoff. */
    protected pauseForMediaChange(): void {
        this.pause();
    }

    // ===== Kind resolution =====

    /**
     * The deck a media should play through. Videos normally use the "video"
     * deck, but fall back to "audio" when audio-only mode is on and the video
     * exposes an audio source. Everything non-video plays as "audio".
     */
    protected _effectiveKind(media: TPlayableMedia | undefined): TMediaKind {
        if (
            media &&
            (isMissing(media) || this._soundOnlyVideoId === media.publicId)
        )
            return "audio";
        if (
            media &&
            isVideo(media) &&
            this._audioOnlyAtom.get() &&
            getMediaAudioUrl(media)
        ) {
            return "audio";
        }
        return media && isVideo(media) ? "video" : "audio";
    }

    /** Whether audio-only mode is available for the given media. */
    canPlayAudioOnly(media: TPlayableMedia | undefined): boolean {
        return !!media && isVideo(media) && !!getMediaAudioUrl(media);
    }

    /** Application adapters report foreground/resume without leaking runtime APIs. */
    protected subscribeToResume(_listener: () => void): () => void {
        return () => {};
    }

    // ===== Public API =====

    init(): void {
        if (this._init) return;
        this._init = true;
        const generation = ++this._synchronizationGeneration;
        const isCurrent = (): boolean =>
            this._init && generation === this._synchronizationGeneration;
        const socket = getRockIt().webSocketManager;
        const onCurrentMedia: WebSocketMessageHandler<
            EWebSocketMessage.CurrentMedia
        > = async (data): Promise<void> => {
            if (!isCurrent()) return;
            if (!data.isPlaybackOwner) {
                this._syncOwner = false;
                this._playbackConfirmed = false;
                this._playRequested = false;
                const pending = this._pendingPlaybackId;
                this.pause();
                this._pendingPlaybackId = pending;
                this._playingAtom.set(false);
                return;
            }
            const requested = this._pendingPlaybackId === data.playbackId;
            if (requested) this._pendingPlaybackId = undefined;
            // The queue handler applies the acknowledged media in the same dispatch.
            await Promise.resolve();
            if (!isCurrent() || this._playbackId !== data.playbackId) return;
            this._syncOwner = true;
            this._playbackConfirmed = true;
            if (requested) this._playRequested = true;
            await this._mediaLoadPromise;
            if (
                isCurrent() &&
                this._playbackId === data.playbackId &&
                this._syncOwner &&
                this._playbackConfirmed &&
                this._playRequested &&
                !this._pendingPlaybackId
            ) {
                const media = getRockIt().queueManager.currentMedia;
                if (media?.publicId === this._playbackMediaId)
                    this.playNative(this._effectiveKind(media));
            }
        };
        const onCurrentTime: WebSocketMessageHandler<
            EWebSocketMessage.CurrentTime
        > = (data): void => {
            if (!isCurrent()) return;
            const media = getRockIt().queueManager.currentMedia;
            if (
                !media ||
                data.mediaPublicId !== media.publicId ||
                data.queueMediaId !==
                    getRockIt().queueManager.currentQueueMediaId ||
                this._isSeeking
            )
                return;
            if (
                !this._syncOwner &&
                !this._hasRemotePlayback &&
                !this._loadingPlayback
            ) {
                this._playbackId = data.playbackId;
                this._hasRemotePlayback = true;
            }
            if (data.playbackId !== this._playbackId) return;
            const time = data.currentTimeMs / 1000;
            const duration = this.getPlaybackDuration(media);
            if (
                !Number.isFinite(time) ||
                time < 0 ||
                (duration && time > duration)
            )
                return;
            if (data.isSeek && !this._loadingPlayback)
                this.setCurrentTime(time, false);
            else if (!this._syncOwner) this._currentTimeAtom.set(time);
        };
        const onVisibility = (): void => {
            if (!isCurrent()) return;
            const currentMedia = getRockIt().queueManager.currentMedia;
            if (
                this._playingAtom.get() &&
                currentMedia &&
                this.isNativePaused(this._effectiveKind(currentMedia))
            )
                this.play();
        };
        socket.onMessage(EWebSocketMessage.CurrentMedia, onCurrentMedia);
        socket.onMessage(EWebSocketMessage.CurrentTime, onCurrentTime);
        const unsubscribeResume = this.subscribeToResume(onVisibility);
        // The setting arrives with the session and changes when the user toggles it.
        const unsubscribeSession = getRockIt().userManager.sessionAtom.listen(
            (): void => {
                if (isCurrent()) this.refreshLoudnessNormalization();
            }
        );
        const unsubscribeQueue = getRockIt().queueManager.queueAtom.listen(
            (): void => {
                if (isCurrent() && this._playingAtom.get())
                    this._prepareNextDownload();
            }
        );
        const unsubscribeMedia =
            getRockIt().queueManager.currentMediaAtom.listen((media): void => {
                if (isCurrent() && media) void this._showPictureAsync(media);
            });
        if (this._resumeMediaAfterRestart) {
            const resume = this._pendingMediaResume;
            void Promise.resolve()
                .then(async (): Promise<void> => {
                    if (!isCurrent() || !resume) return;
                    this._resumeMediaAfterRestart = false;
                    const resumed = await resume();
                    if (!resumed && this._pendingMediaResume === resume)
                        this._pendingMediaResume = undefined;
                    if (resumed && isCurrent() && this._playRequested)
                        this.play();
                })
                .catch((error: unknown): void => {
                    if (isCurrent())
                        console.error(
                            "MediaPlayerManager: resumed load failed",
                            error
                        );
                });
        }
        this._synchronizationCleanup = (): void => {
            socket.offMessage(EWebSocketMessage.CurrentMedia, onCurrentMedia);
            socket.offMessage(EWebSocketMessage.CurrentTime, onCurrentTime);
            unsubscribeResume();
            unsubscribeSession();
            unsubscribeQueue();
            unsubscribeMedia();
        };
    }

    /** Release synchronization without stopping the transport during a shell restart. */
    stopSynchronization(): void {
        this._init = false;
        this._synchronizationGeneration++;
        this._workGeneration++;
        this._cancelErrorRetry();
        if (this._loadingPlayback) {
            this._resumeMediaAfterRestart = true;
            this._playbackId = "";
            this._mediaLoadPromise = undefined;
            this._loadingPlayback = false;
            this._loadingAtom.set(false);
        }
        this._synchronizationCleanup?.();
        this._synchronizationCleanup = undefined;
    }

    play(): void {
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;
        this._playRequested = true;

        if (!this._syncOwner && this._loadingPlayback) {
            const generation = this._workGeneration;
            const mediaId = currentMedia.publicId;
            const queueId = getRockIt().queueManager.currentQueueMediaId;
            void this._mediaLoadPromise?.then((): void => {
                if (
                    generation === this._workGeneration &&
                    this._playRequested &&
                    getRockIt().queueManager.currentMedia?.publicId ===
                        mediaId &&
                    getRockIt().queueManager.currentQueueMediaId === queueId
                )
                    this.play();
            });
            return;
        }
        if (
            !this._syncOwner &&
            this._playbackMediaId === currentMedia.publicId &&
            this._playbackQueueId ===
                getRockIt().queueManager.currentQueueMediaId
        ) {
            this._playbackId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            this._syncOwner = true;
            this._playbackConfirmed = false;
            this._sendCurrentMedia(currentMedia);
            this.setCurrentTime(this._currentTimeAtom.get(), false);
        }
        if (
            this._syncOwner &&
            !this._playingAtom.get() &&
            this._playbackMediaId === currentMedia.publicId &&
            this._playbackQueueId ===
                getRockIt().queueManager.currentQueueMediaId &&
            this._pendingPlaybackId !== this._playbackId
        ) {
            this._playbackConfirmed = false;
            this._sendCurrentMedia(currentMedia);
        }
        void this._playLoadedAsync();
    }

    private async _playLoadedAsync(): Promise<void> {
        const generation = this._workGeneration;
        const { queueManager, webSocketManager } = getRockIt();
        const mediaId = queueManager.currentMedia?.publicId;
        const queueId = queueManager.currentQueueMediaId;
        await this.setMedia();
        // A finished download replaces the queue entry, so compare its ID. That
        // can also change which player it needs, so choose it only now.
        const media = queueManager.currentMedia;
        if (
            generation === this._workGeneration &&
            !this._loadingPlayback &&
            this._syncOwner &&
            (this._playbackConfirmed || !webSocketManager.isConnected) &&
            this._playRequested &&
            media?.publicId === mediaId &&
            this._playbackMediaId === mediaId &&
            queueManager.currentQueueMediaId === queueId
        )
            this.playNative(this._effectiveKind(media));
    }

    pause(): void {
        this._cancelErrorRetry();
        this._playRequested = false;
        this._pendingPlaybackId = undefined;
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        this.pauseNative("video");
        this.pauseNative("audio");
    }

    togglePlayPause(): void {
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        const kind = this._effectiveKind(currentMedia);
        if (this.isNativePaused(kind)) this.play();
        else this.pause();
    }

    togglePlayPauseOrSetMedia(): void {
        void this._togglePlayPauseOrSetMedia();
    }

    protected async _togglePlayPauseOrSetMedia(): Promise<void> {
        const generation = this._workGeneration;
        const queueId = getRockIt().queueManager.currentQueueMediaId;
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        await this.setMedia();
        if (
            generation !== this._workGeneration ||
            currentMedia !== getRockIt().queueManager.currentMedia ||
            queueId !== getRockIt().queueManager.currentQueueMediaId
        )
            return;
        const kind = this._effectiveKind(currentMedia);
        if (this.isNativePaused(kind)) this.play();
        else this.pause();
    }

    playStream(url: string): void {
        void this._playStream(url);
    }

    protected async _playStream(url: string): Promise<void> {
        await this.setMedia();
        this._loadedAudioUri = url;
        await this.loadNativeSource("audio", url);
        this.setNativeVolume("audio", this._volumeAtom.get());
        this.seekNative("audio", 0);
        this.play();
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (currentMedia) {
            this._sendCurrentMedia(currentMedia);
        }
    }

    beginSeek(): void {
        this._isSeeking = true;
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;
        this._seekFrom = this.getNativePosition(
            this._effectiveKind(currentMedia)
        );
        this._publishPlaybackPosition("seek", this._seekFrom, this._seekFrom);
    }

    private _clampQueueTime(time: number): number {
        const item = getRockIt().queueManager.currentQueueItem;
        const start = (item?.startTimeMs ?? 0) / 1000;
        const end = item?.endTimeMs == null ? Infinity : item.endTimeMs / 1000;
        return Math.max(
            start,
            Math.min(end, Number.isFinite(time) ? time : start)
        );
    }

    /** Whether the loaded audio may still have been downloading when it was loaded. */
    private _isGrowingSource(): boolean {
        const streamId = getLiveStreamId(this._loadedAudioUri);
        return streamId !== undefined && streamId !== this._completeStreamId;
    }

    /**
     * Media that is still downloading only plays forward. Once the download has
     * finished the same address serves the whole file, so load it again to seek.
     */
    private async _seekGrowingSourceAsync(
        time: number,
        sendMessage: boolean
    ): Promise<void> {
        const streamId = getLiveStreamId(this._loadedAudioUri);
        if (streamId === undefined) return;
        const playbackId = this._playbackId;
        const generation = this._workGeneration;
        const request = ++this._liveSeekRequest;
        const stream = await getRockIt().http.waitForStream(streamId);
        if (
            request !== this._liveSeekRequest ||
            generation !== this._workGeneration ||
            playbackId !== this._playbackId
        )
            return;
        const complete = stream.isOk() && stream.result.status === "complete";
        if (!complete && time > 0) {
            this._currentTimeAtom.set(this.getNativePosition("audio"));
            return;
        }
        if (complete) {
            this._completeStreamId = streamId;
            const media = getRockIt().queueManager.currentMedia;
            if (media && isMissing(media))
                await getRockIt().queueManager.refreshDownloadedMediaAsync(
                    media.publicId
                );
            if (
                request !== this._liveSeekRequest ||
                playbackId !== this._playbackId
            )
                return;
        }
        await this._reloadAtAsync(complete ? time : 0, sendMessage);
    }

    setCurrentTime(time: number, sendMessage: boolean = true): void {
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        time = this._clampQueueTime(time);
        if (this._isGrowingSource()) {
            void this._seekGrowingSourceAsync(time, sendMessage);
            return;
        }
        this._endedPlaybackId = undefined;
        this._lastTime = time;
        this._startBookmarkPending = time <= 0;
        const kind: TMediaKind = this._effectiveKind(currentMedia);
        const timeFrom = this.getNativePosition(kind);
        this._publishPlaybackPosition("seek", timeFrom, time);
        this.seekNative(kind, time);
        if (sendMessage) {
            this._sendSeek(currentMedia.publicId, timeFrom, time);
        }
        this._currentTimeAtom.set(time);
    }

    endSeek(time: number): void {
        this._isSeeking = false;
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        time = this._clampQueueTime(time);
        if (this._isGrowingSource()) {
            void this._seekGrowingSourceAsync(time, true);
            return;
        }
        this._endedPlaybackId = undefined;
        this._lastTime = time;
        this._startBookmarkPending = time <= 0;
        const kind: TMediaKind = this._effectiveKind(currentMedia);
        this._publishPlaybackPosition("seek", this._seekFrom, time);
        this.seekNative(kind, time);
        this._currentTimeAtom.set(time);
        this._sendSeek(currentMedia.publicId, this._seekFrom, time);
    }

    protected _sendSeek(
        publicId: string,
        timeFrom: number,
        timeTo: number
    ): void {
        getRockIt().webSocketManager.sendSeek({
            mediaPublicId: publicId,
            playbackId: this._playbackId,
            queueMediaId: this._playbackQueueId ?? 0,
            timeFrom,
            timeTo,
        });
    }

    mute(): void {
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        this._mutePreviousVolume = this.volume;
        this.volume = 0;
        this._muted = true;
    }

    unmute(): void {
        if (this._mutePreviousVolume !== undefined) {
            this.volume = this._mutePreviousVolume;
            this._mutePreviousVolume = undefined;
        }
        this._muted = false;
    }

    toggleMute(): void {
        if (this._muted) {
            this.unmute();
        } else {
            this.mute();
        }
    }

    setCrossFade(seconds: number): void {
        this._crossFadeAtom.set(Math.max(0, Math.min(12, seconds)));
    }

    toggleAudioOnly(): void {
        void this.setAudioOnly(!this._audioOnlyAtom.get());
    }

    /**
     * Switch a video between full video and audio-only playback, reloading the
     * current media onto the other deck while preserving position and play
     * state. No-op when the value is unchanged.
     */
    async setAudioOnly(enabled: boolean): Promise<void> {
        if (this._audioOnlyAtom.get() === enabled) return;

        const currentMedia = getRockIt().queueManager.currentMedia;

        // Nothing is loaded that would be affected — just record the preference.
        if (
            !currentMedia ||
            !isVideo(currentMedia) ||
            isMissing(currentMedia)
        ) {
            this._audioOnlyAtom.set(enabled);
            return;
        }

        const generation = this._workGeneration;
        const queueId = getRockIt().queueManager.currentQueueMediaId;
        const wasPlaying = this._playingAtom.get();
        const position = this.getNativePosition(
            this._effectiveKind(currentMedia)
        );

        this._audioOnlyAtom.set(enabled);

        // Reload onto the deck the new mode requires (setMedia clears the other
        // deck), restore the playhead, then resume if we were playing.
        this._playbackId = "";
        await this.setMedia();
        if (
            generation !== this._workGeneration ||
            currentMedia !== getRockIt().queueManager.currentMedia ||
            queueId !== getRockIt().queueManager.currentQueueMediaId
        )
            return;
        this.setCurrentTime(position, false);
        if (wasPlaying) this.play();
    }

    async setMedia(
        useSavedCurrentTime: boolean = false,
        remotePlaybackId?: string,
        remoteTimeMs: number = 0,
        isPlaybackOwner: boolean = false
    ): Promise<void> {
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;
        const queueId = getRockIt().queueManager.currentQueueMediaId;
        const changed =
            this._playbackMediaId !== currentMedia.publicId ||
            this._playbackQueueId !== queueId ||
            !this._playbackId ||
            (remotePlaybackId !== undefined &&
                remotePlaybackId !== this._playbackId);
        if (!changed) {
            await this._mediaLoadPromise;
            return;
        }

        this._abandonLiveWait?.();
        this._loadingPlayback = true;
        const requested = this._playRequested;
        const pending = this._pendingPlaybackId;
        this.pauseForMediaChange();
        this._playRequested = remotePlaybackId === undefined && requested;
        this._pendingPlaybackId = pending;
        this._playbackMediaId = currentMedia.publicId;
        this._playbackQueueId = queueId;
        this._playbackId =
            remotePlaybackId ??
            `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        this._syncOwner =
            isPlaybackOwner ||
            (remotePlaybackId === undefined && !useSavedCurrentTime);
        this._playbackConfirmed = isPlaybackOwner;
        this._hasRemotePlayback = remotePlaybackId !== undefined;
        this._lastTime = 0;
        this._lastWsSyncTime = 0;
        this._triggeredBookmarkPublicIdsAtom.set([]);
        const startAt = this._clampQueueTime(
            remotePlaybackId !== undefined
                ? remoteTimeMs / 1000
                : useSavedCurrentTime
                  ? (getRockIt().userManager.currentTimeMsAtom.get() ?? 0) /
                    1000
                  : 0
        );
        this._endedPlaybackId = undefined;
        this._lastTime = startAt;
        this._startBookmarkPending = startAt <= 0;
        this._currentTimeAtom.set(startAt);
        if (
            this._syncOwner &&
            remotePlaybackId === undefined &&
            this._playRequested
        )
            this._sendCurrentMedia(currentMedia);
        const playbackId = this._playbackId;
        const generation = this._workGeneration;
        const request = ++this._loadRequest;
        const isCurrent = (): boolean =>
            generation === this._workGeneration &&
            this._playbackId === playbackId &&
            currentMedia.publicId ===
                getRockIt().queueManager.currentMedia?.publicId &&
            queueId === getRockIt().queueManager.currentQueueMediaId;
        this._pendingMediaResume = async (): Promise<boolean> => {
            if (
                request !== this._loadRequest ||
                currentMedia !== getRockIt().queueManager.currentMedia ||
                queueId !== getRockIt().queueManager.currentQueueMediaId
            )
                return false;
            await this.setMedia(
                useSavedCurrentTime,
                remotePlaybackId,
                remoteTimeMs,
                isPlaybackOwner
            );
            return (
                currentMedia === getRockIt().queueManager.currentMedia &&
                queueId === getRockIt().queueManager.currentQueueMediaId
            );
        };
        const previousLoad = this._mediaLoadPromise;
        this._mediaLoadPromise = (async (): Promise<void> => {
            await previousLoad?.catch((error): void => {
                console.error(
                    "MediaPlayerManager: previous load failed",
                    error
                );
            });
            if (!isCurrent()) return;
            await this._loadMedia(currentMedia, startAt, isCurrent);
        })();
        await this._mediaLoadPromise;
    }

    private async _loadMedia(
        media: TPlayableMedia,
        startAt: number,
        isCurrent: () => boolean
    ): Promise<void> {
        this._soundOnlyVideoId = undefined;
        try {
            let liveUri: string | undefined;
            if (isMissing(media)) {
                if (!this._playRequested || !this._syncOwner) {
                    // Looking at the queue is no reason to download; playing is.
                    this._playbackMediaId = "";
                    return;
                }
                liveUri = await this._openLiveAsync(media, isCurrent);
                if (!liveUri || !isCurrent()) return;
                // It may have been complete already, and the queue refreshed.
                media = getRockIt().queueManager.currentMedia ?? media;
                if (isMissing(media)) {
                    if (isVideo(media)) this._soundOnlyVideoId = media.publicId;
                } else liveUri = undefined;
            }
            const kind = this._effectiveKind(media);
            const uri =
                liveUri ?? (await this.resolveMediaUriAsync(media, kind));
            if (!uri || !isCurrent()) return;
            if (kind === "audio") this._clearVideo();
            else this._clearAudio();
            if (kind === "audio") this._loadedAudioUri = uri;
            else this._loadedVideoUri = uri;
            await this.loadNativeSource(kind, uri);
            if (!isCurrent()) return;
            this.setNativeVolume(kind, this._volumeAtom.get());
            this.seekNative(
                kind,
                this._syncOwner ? startAt : this._currentTimeAtom.get()
            );
            const position = this.getNativePosition(kind);
            this._publishPlaybackPosition("seek", position, position);
            await this.afterMediaLoadedAsync(media, kind, uri);
        } finally {
            if (isCurrent()) {
                this._loadingPlayback = false;
                this._pendingMediaResume = undefined;
            }
        }
    }

    /**
     * Ask the server for missing media and wait until it can be heard. Returns
     * the address of the audio, which is served while it is being downloaded.
     */
    private async _openLiveAsync(
        media: TPlayableMedia,
        isCurrent: () => boolean
    ): Promise<string | undefined> {
        const { http, queueManager } = getRockIt();
        this._loadingAtom.set(true);
        this._clearVideo();
        this._clearAudio();
        // The next load waits for this one, so skipping must not wait for the server.
        const abandoned = new Promise<undefined>((resolve) => {
            this._abandonLiveWait = (): void => resolve(undefined);
        });
        const started = await Promise.race([
            http.startStream({ mediaPublicId: media.publicId }),
            abandoned,
        ]);
        const deadline = Date.now() + LIVE_START_TIMEOUT_MS;
        while (started?.isOk() && isCurrent() && Date.now() < deadline) {
            const { downloadPublicId } = started.result;
            // The server answers when the audio is ready or after a few seconds.
            const stream = await Promise.race([
                http.waitForStream(downloadPublicId),
                abandoned,
            ]);
            if (!stream?.isOk() || stream.result.status === "failed") break;
            if (stream.result.status === "preparing") continue;
            if (stream.result.status === "complete") {
                this._completeStreamId = downloadPublicId;
                await queueManager.refreshDownloadedMediaAsync(media.publicId);
            }
            return getLiveStreamUrl(downloadPublicId);
        }
        if (isCurrent()) this._handleDownloadError();
        return undefined;
    }

    /** Move on from media that could not be downloaded; playing it again retries. */
    private _handleDownloadError(): void {
        const { notificationManager, userManager, vocabularyManager } =
            getRockIt();
        notificationManager.notifyError(
            vocabularyManager.vocabulary.ERROR_STARTING_DOWNLOAD
        );
        // Repeating a download that fails would only ask for it again and again.
        if (userManager.repeatModeAtom.get() === ERepeatMode.ONE) this.pause();
        else this._handleMediaError(DOWNLOAD_ERROR_SKIP_DELAY_MS);
        this._playbackMediaId = "";
    }

    /** Start downloading what comes next, so that skipping to it is instant. */
    private _prepareNextDownload(): void {
        if (!this._syncOwner) return;
        const { http, queueManager } = getRockIt();
        const next = queueManager.peekNextQueueItem();
        if (
            !next ||
            next.queueMediaId === queueManager.currentQueueMediaId ||
            !isMissing(next.media) ||
            next.media.publicId === this._preparedMediaId
        )
            return;
        const mediaId = next.media.publicId;
        this._preparedMediaId = mediaId;
        void http.startStream({ mediaPublicId: mediaId }).then((started) => {
            // Playing it later asks again and reports what is wrong.
            if (!started.isOk() && this._preparedMediaId === mediaId)
                this._preparedMediaId = undefined;
        });
    }

    /** Continue a video with its picture once its download has finished. */
    private async _showPictureAsync(media: TPlayableMedia): Promise<void> {
        if (
            isMissing(media) ||
            !this._syncOwner ||
            this._loadingPlayback ||
            media.publicId !== this._soundOnlyVideoId ||
            this._audioOnlyAtom.get()
        )
            return;
        await this._reloadAtAsync(this.getNativePosition("audio"), false);
    }

    /** Load the current media again and continue from the given position. */
    private async _reloadAtAsync(
        time: number,
        sendMessage: boolean
    ): Promise<void> {
        const generation = this._workGeneration;
        const queueId = getRockIt().queueManager.currentQueueMediaId;
        this._playbackId = "";
        await this.setMedia();
        if (
            generation !== this._workGeneration ||
            queueId !== getRockIt().queueManager.currentQueueMediaId
        )
            return;
        if (time > 0) this.setCurrentTime(time, sendMessage);
        if (this._playRequested) this.play();
    }

    protected _clearVideo(): void {
        this.clearNativeSource("video");
        this._loadedVideoUri = undefined;
    }

    protected _clearAudio(): void {
        this.clearNativeSource("audio");
        this._loadedAudioUri = undefined;
    }

    protected _sendCurrentMedia(currentMedia: TPlayableMedia): void {
        const queueMediaId = getRockIt().queueManager.currentQueueMediaId;
        const queueType = getRockIt().userManager.queueTypeAtom.get();

        if (queueMediaId === null) return;
        if (queueType === undefined) return;

        if (this._playRequested) this._pendingPlaybackId = this._playbackId;
        getRockIt().webSocketManager.sendCurrentMedia({
            mediaPublicId: currentMedia.publicId,
            playbackId: this._playbackId,
            currentTimeMs: Math.round(this._currentTimeAtom.get() * 1000),
            queueMediaId,
            queueType: queueType,
        });
    }

    private _publishPlaybackPosition(
        kind: PlaybackPosition["kind"],
        timeFrom: number,
        timeTo: number
    ): void {
        const media = getRockIt().queueManager.currentMedia;
        if (!media || !Number.isFinite(timeFrom) || !Number.isFinite(timeTo))
            return;
        this._playbackPositionAtom.set({
            mediaPublicId: media.publicId,
            playbackId: this._playbackId,
            kind,
            timeFrom,
            timeTo,
            seeking: this._isSeeking,
        });
    }

    get playbackPositionAtom(): ReadonlyAtom<PlaybackPosition | undefined> {
        return this._playbackPositionAtom.getReadonlyAtom();
    }

    protected _handleTimeUpdate(time: number): void {
        if (this._isSeeking || this._loadingPlayback || !this._syncOwner)
            return;

        const currentMedia = getRockIt().queueManager.currentMedia;
        if (!currentMedia) return;

        if (
            currentMedia.publicId !== this._playbackMediaId ||
            getRockIt().queueManager.currentQueueMediaId !==
                this._playbackQueueId
        )
            return;
        const duration = this.getPlaybackDuration(currentMedia);
        if (!Number.isFinite(time) || time < 0 || (duration && time > duration))
            return;
        const endMs = getRockIt().queueManager.currentQueueItem?.endTimeMs;
        const reachedEnd = endMs != null && time >= endMs / 1000;
        time = this._clampQueueTime(time);
        this._publishPlaybackPosition(
            "progress",
            this._currentTimeAtom.get(),
            time
        );
        this._currentTimeAtom.set(time);

        // Check bookmarks we've crossed since last update.
        if (reachedEnd) {
            if (
                this._playingAtom.get() &&
                this._endedPlaybackId !== this._playbackId
            ) {
                this.pauseNative(this._effectiveKind(currentMedia));
                this._handleEnded();
            }
            return;
        }
        if (!getRockIt().queueManager.hasCurrentTimeBounds) {
            if (this._startBookmarkPending)
                this._checkStartBookmark(currentMedia.publicId, time);
            this._checkBookmarks(this._lastTime, time);
        }

        this._lastTime = time;

        const now = Date.now();
        if (
            this._playingAtom.get() &&
            currentMedia.publicId === this._playbackMediaId &&
            getRockIt().queueManager.currentQueueMediaId ===
                this._playbackQueueId &&
            now - this._lastWsSyncTime >= WS_TIME_SYNC_INTERVAL_MS
        ) {
            this._lastWsSyncTime = now;
            getRockIt().webSocketManager.sendCurrentTime({
                currentTimeMs: Math.round(time * 1000),
                mediaPublicId: currentMedia.publicId,
                playbackId: this._playbackId,
                queueMediaId: this._playbackQueueId ?? 0,
            });
        }
    }

    /** Applies an autoskip bookmark at the start of the media, once. */
    protected _checkStartBookmark(
        mediaPublicId: string,
        currentTime: number
    ): void {
        const bookmarks = getRockIt()
            .bookmarkManager.currentMediaBookmarksAtom.get()
            .filter(
                (bookmark): boolean => bookmark.mediaPublicId === mediaPublicId
            )
            .sort((a, b): number => a.timestamp - b.timestamp);
        // Bookmarks may not have loaded yet: keep waiting for them.
        if (bookmarks.length === 0) return;
        this._startBookmarkPending = false;

        const [first, next] = bookmarks;
        if (first.mode !== "AUTOSKIP" || first.timestamp > 0) return;
        // The listener already left the skipped section.
        if (next && currentTime >= next.timestamp) return;

        if (getRockIt().userManager.repeatModeAtom.get() === ERepeatMode.ALL) {
            const triggered = this._triggeredBookmarkPublicIdsAtom.get();
            if (triggered.includes(first.publicId)) return;
            this._triggeredBookmarkPublicIdsAtom.push(first.publicId);
        }
        if (next) this.setCurrentTime(next.timestamp, true);
        else getRockIt().queueManager.skipForward();
    }

    protected _checkBookmarks(lastTime: number, currentTime: number): void {
        const repeatMode = getRockIt().userManager.repeatModeAtom.get();

        const isAllMode = repeatMode === ERepeatMode.ALL;
        const triggeredIds = this._triggeredBookmarkPublicIdsAtom.get();

        const bookmarks =
            getRockIt().bookmarkManager.currentMediaBookmarksAtom.get();

        const sortedBookmarks = [...bookmarks].sort(
            (a, b): number => a.timestamp - b.timestamp
        );

        for (let i = 0; i < sortedBookmarks.length; i++) {
            const bookmark = sortedBookmarks[i];
            if (!(
                lastTime < bookmark.timestamp &&
                bookmark.timestamp <= currentTime &&
                currentTime - bookmark.timestamp < 1
            )) {
                continue;
            }

            if (
                repeatMode === ERepeatMode.OFF &&
                bookmark.mode === "PREVIOUS_BOOKMARK"
            ) {
                continue;
            }

            if (isAllMode && triggeredIds.includes(bookmark.publicId)) {
                continue;
            }

            if (bookmark.mode === "AUTOSKIP") {
                if (isAllMode) {
                    this._triggeredBookmarkPublicIdsAtom.push(
                        bookmark.publicId
                    );
                }
                const nextBookmark = sortedBookmarks[i + 1];
                if (nextBookmark) {
                    this.setCurrentTime(nextBookmark.timestamp, true);
                } else {
                    getRockIt().queueManager.skipForward();
                }
                return;
            }

            if (bookmark.mode === "REPEAT_FROM_BEGINNING") {
                if (isAllMode) {
                    this._triggeredBookmarkPublicIdsAtom.push(
                        bookmark.publicId
                    );
                }
                this.setCurrentTime(0, true);
                return;
            }

            if (bookmark.mode === "PREVIOUS_BOOKMARK") {
                if (isAllMode) {
                    this._triggeredBookmarkPublicIdsAtom.push(
                        bookmark.publicId
                    );
                }
                const prevBookmark = i > 0 ? sortedBookmarks[i - 1] : null;
                if (prevBookmark) {
                    this.setCurrentTime(prevBookmark.timestamp, true);
                } else {
                    this.setCurrentTime(0, true);
                }
                return;
            }
        }
    }

    private _cancelErrorRetry(): void {
        this._errorRequest++;
        clearTimeout(this._errorTimer);
        this._errorTimer = undefined;
    }

    protected _handleMediaError(skipDelayMs = MEDIA_ERROR_SKIP_DELAY_MS): void {
        this._cancelErrorRetry();
        const generation = this._workGeneration;
        const request = this._errorRequest;
        this._loadingAtom.set(false);

        const repeat = getRockIt().userManager.repeatModeAtom.get();
        const queue = getRockIt().queueManager.queue;
        const currentId = getRockIt().queueManager.currentQueueMediaId;
        const direction = getRockIt().queueManager.lastNavigationDirection;

        getRockIt().notificationManager.notifyError(
            getRockIt().vocabularyManager.vocabulary.ERROR_LOADING_MEDIA_FILE
        );

        const identity = getRockIt().queueManager.queueIdentity;
        if (identity !== this._failedQueueIdentity) {
            this._failedQueueItems.clear();
            this._failedQueueIdentity = identity;
        }
        if (currentId !== null) this._failedQueueItems.add(currentId);
        // Keep the failed current item as the traversal anchor. Exclude previous
        // failures so an error cascade is bounded.
        const queueItems = queue
            .filter(
                (item) =>
                    item.queueMediaId === currentId ||
                    !this._failedQueueItems.has(item.queueMediaId)
            )
            .map((item) => ({
                publicId: item.media.publicId,
                queueMediaId: item.queueMediaId,
            }));
        const hasAlternative = queueItems.some(
            (item) => item.queueMediaId !== currentId
        );
        if (!hasAlternative && repeat !== ERepeatMode.ONE) {
            this.pause();
            return;
        }
        const { action, nextId } = resolveOnMediaError(
            queueItems,
            currentId,
            repeat,
            direction
        );
        if (action === EQueueAction.REPLAY) {
            // Retain backoff for repeat-one retries, and never revive an old
            // request after the user pauses or selects another track.
            const playbackId = this._playbackId;
            this._errorTimer = setTimeout((): void => {
                if (
                    generation !== this._workGeneration ||
                    request !== this._errorRequest ||
                    this._playbackId !== playbackId ||
                    getRockIt().queueManager.queueIdentity !== identity ||
                    !this._playRequested
                )
                    return;
                this._errorTimer = undefined;
                void this.setMedia().then((): void => {
                    if (
                        generation === this._workGeneration &&
                        this._playbackId === playbackId &&
                        this._playRequested
                    )
                        this.play();
                });
            }, 1000);
        } else if (action === EQueueAction.PLAY && nextId !== null) {
            // Give a failed stream time to recover before moving on. Keep the
            // current playback and queue identity so manual navigation or a
            // queue replacement during the delay takes precedence.
            const playbackId = this._playbackId;
            const queueId = currentId;
            this._errorTimer = setTimeout((): void => {
                const queueManager = getRockIt().queueManager;
                if (
                    generation !== this._workGeneration ||
                    request !== this._errorRequest ||
                    this._playbackId !== playbackId ||
                    queueManager.queueIdentity !== identity ||
                    queueManager.currentQueueMediaId !== queueId ||
                    !this._playRequested
                )
                    return;
                this._errorTimer = undefined;
                queueManager.setQueueMediaId(nextId, direction);
                this.play();
            }, skipDelayMs);
        } else {
            this.pause();
        }
    }

    protected _handleEnded(): void {
        if (this._loadingPlayback || !this._syncOwner) return;
        const currentMedia = getRockIt().queueManager.currentMedia;
        if (
            currentMedia?.publicId !== this._playbackMediaId ||
            getRockIt().queueManager.currentQueueMediaId !==
                this._playbackQueueId
        )
            return;
        if (this._endedPlaybackId === this._playbackId) return;
        this._endedPlaybackId = this._playbackId;
        if (currentMedia) {
            getRockIt().webSocketManager.sendMediaEnded({
                mediaPublicId: currentMedia.publicId,
                playbackId: this._playbackId,
                queueMediaId: this._playbackQueueId ?? 0,
            });
        }

        const repeat = getRockIt().userManager.repeatModeAtom.get();
        const queue = getRockIt().queueManager.queue;
        const currentId = getRockIt().queueManager.currentQueueMediaId;

        const queueItems = queue.map(
            (item): { publicId: string; queueMediaId: number } => ({
                publicId: item.media.publicId,
                queueMediaId: item.queueMediaId,
            })
        );

        const { action, nextId } = resolveNextOnEnd(
            queueItems,
            currentId,
            repeat
        );

        if (action === EQueueAction.REPLAY) {
            this.setCurrentTime(0, false);
            this.play();
        } else if (action === EQueueAction.PLAY && nextId !== null) {
            getRockIt().queueManager.setQueueMediaId(nextId, 1);
            this.play();
        } else if (action === EQueueAction.AUTOPLAY) {
            const generation = this._workGeneration;
            const identity = getRockIt().queueManager.queueIdentity;
            void getRockIt()
                .queueManager.startAutoplayAsync()
                .then((started): void => {
                    if (
                        generation !== this._workGeneration ||
                        !this._playRequested ||
                        getRockIt().queueManager.queueIdentity !== identity ||
                        (currentId !==
                            getRockIt().queueManager.currentQueueMediaId &&
                            !started)
                    )
                        return;
                    if (started) {
                        this.play();
                        return;
                    }
                    this._playingAtom.set(false);
                })
                .catch((): void => {
                    if (
                        generation === this._workGeneration &&
                        getRockIt().queueManager.queueIdentity === identity &&
                        currentId ===
                            getRockIt().queueManager.currentQueueMediaId
                    )
                        this._playingAtom.set(false);
                });
        } else {
            this._playingAtom.set(false);
        }
    }

    // ===== Loudness normalization =====

    /** On unless the user turned it off; sessions saved before the setting default on. */
    protected loudnessNormalizationEnabled(): boolean {
        return (
            getRockIt().userManager.sessionAtom.get()?.normalizeLoudness !==
            false
        );
    }

    /**
     * Factor (0..1] a platform multiplies the user's volume by for this media.
     * Platforms apply it per native element, so a crossfade keeps each track's own.
     */
    protected normalizationFactor(
        media: TPlayableMedia | null | undefined
    ): number {
        return loudnessNormalizationFactor(
            media,
            this.loudnessNormalizationEnabled()
        );
    }

    /** Reapply the volume so a changed setting is heard immediately. */
    protected refreshLoudnessNormalization(): void {
        const media = getRockIt().queueManager.currentMedia;
        if (!media) return;
        this.setNativeVolume(
            this._effectiveKind(media),
            this._volumeAtom.get()
        );
    }

    set volume(value: number) {
        const currentMedia = getRockIt().queueManager.currentMedia;
        const clamped = Math.max(0, Math.min(1, value));

        const kind: TMediaKind = this._effectiveKind(currentMedia);
        this.setNativeVolume(kind, clamped);
        this._volumeAtom.set(clamped);
    }

    get volume(): number {
        const currentMedia = getRockIt().queueManager.currentMedia;
        const kind: TMediaKind = this._effectiveKind(currentMedia);
        return this.getNativeVolume(kind);
    }

    get currentTime(): number {
        return this._currentTimeAtom.get();
    }

    /** Read the local playhead for animation without publishing a playback event. */
    readPlaybackTimeForDisplay(): number {
        const time = this.currentTime;
        if (!this._syncOwner || this._loadingPlayback || this._isSeeking)
            return time;
        const { currentMedia, currentQueueMediaId } = getRockIt().queueManager;
        if (
            !currentMedia ||
            currentMedia.publicId !== this._playbackMediaId ||
            currentQueueMediaId !== this._playbackQueueId
        )
            return time;
        const position = this.getNativePosition(
            this._effectiveKind(currentMedia)
        );
        if (!Number.isFinite(position) || position < 0) return time;
        // Native seeks can take effect after the destination reaches the UI.
        if (
            this._playbackPositionAtom.get()?.kind === "seek" &&
            Math.abs(position - time) > 0.25
        )
            return time;
        return position;
    }

    get isPlaybackOwner(): boolean {
        return this._syncOwner && this._playbackConfirmed;
    }

    get playingAtom(): ReadonlyAtom<boolean> {
        return this._playingAtom.getReadonlyAtom();
    }

    get loadingAtom(): ReadonlyAtom<boolean> {
        return this._loadingAtom.getReadonlyAtom();
    }

    get currentTimeAtom(): ReadonlyAtom<number> {
        return this._currentTimeAtom.getReadonlyAtom();
    }

    get volumeAtom(): ReadonlyAtom<number> {
        return this._volumeAtom.getReadonlyAtom();
    }

    get crossFadeAtom(): ReadonlyAtom<number> {
        return this._crossFadeAtom.getReadonlyAtom();
    }

    get audioOnlyAtom(): ReadonlyAtom<boolean> {
        return this._audioOnlyAtom.getReadonlyAtom();
    }

    get triggeredBookmarkPublicIdsAtom(): ReadonlyArrayAtom<string> {
        return this._triggeredBookmarkPublicIdsAtom.getReadonlyAtom();
    }
}
