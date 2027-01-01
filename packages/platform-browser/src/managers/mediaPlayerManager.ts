import { fetchAudioBounds } from "@rockit/platform-browser/audio/bounds";
import {
    DEFAULT_TRANSITIONS,
    transitionDuration,
    TransitionMixer,
} from "@rockit/platform-browser/audio/transitionMixer";
import type { WebTransitionSettings } from "@rockit/platform-browser/models/transitions";
import { resolveOfflineAudioUrl } from "@rockit/platform-browser/offline/store";
import { isIOS } from "@rockit/platform-browser/utils/isIOS";
import type { AudioBoundsResponse } from "@rockit/shared";
import {
    BaseMediaPlayerManager,
    createAtom,
    getMediaAlbum,
    getMediaAudioUrl,
    getMediaDuration,
    getMediaVideoUrl,
    getRockIt,
    isSong,
    isVideo,
    type ReadonlyAtom,
    type TMediaKind,
    type TPlayableMedia,
} from "@rockit/shared";

/**
 * Web media player: implements the shared BaseMediaPlayerManager primitives
 * against HTML <audio>/<video> elements. All playback/queue orchestration lives
 * in the base class.
 */
export class MediaPlayerManager extends BaseMediaPlayerManager {
    private readonly nativePlayingRevision = createAtom(0);
    private readonly nativePlaybackRevision = createAtom(0);
    /** Reporting only: inactive decks may also change the browser's Now Playing state. */
    get nativePlaybackRevisionAtom(): ReadonlyAtom<number> {
        return this.nativePlaybackRevision.getReadonlyAtom();
    }
    private reportNativePlaybackChange = (): void => {
        this.nativePlaybackRevision.set(this.nativePlaybackRevision.get() + 1);
    };

    /** Emitted for confirmed native playing events, including buffered deck handoffs. */
    get nativePlayingRevisionAtom(): ReadonlyAtom<number> {
        return this.nativePlayingRevision.getReadonlyAtom();
    }
    private confirmNativePlaying(): void {
        this.onNativePlaying();
        this.nativePlayingRevision.set(this.nativePlayingRevision.get() + 1);
    }

    static #instance: MediaPlayerManager;

    protected override subscribeToResume(listener: () => void): () => void {
        if (typeof document === "undefined") return () => {};
        const onVisibility = (): void => {
            if (!document.hidden) listener();
        };
        document.addEventListener("visibilitychange", onVisibility);
        return () =>
            document.removeEventListener("visibilitychange", onVisibility);
    }

    private static _isiOS(): boolean {
        return isIOS();
    }

    private _durationAtom = createAtom<number>(0);

    get durationAtom(): ReadonlyAtom<number> {
        return this._durationAtom.getReadonlyAtom();
    }

    /** The loaded resource owns duration; catalog lengths may describe another edit. */
    protected override getPlaybackDuration(
        media: TPlayableMedia
    ): number | undefined {
        const el = this._el(this._effectiveKind(media));
        return el &&
            el.readyState >= 1 &&
            Number.isFinite(el.duration) &&
            el.duration > 0
            ? el.duration
            : super.getPlaybackDuration(media);
    }

    private _publishDuration(): void {
        const media = getRockIt().queueManager.currentMedia;
        const el = this._el(this._effectiveKind(media));
        if (!el || el.readyState < 1 || !(el.duration > 0)) {
            this._durationAtom.set(0);
            return;
        }
        // A song that is still downloading has no length of its own yet.
        this._durationAtom.set(
            Number.isFinite(el.duration)
                ? el.duration
                : (getMediaDuration(media) ?? 0)
        );
    }

    private _audio?: HTMLAudioElement;
    private _video?: HTMLVideoElement;
    private _videoContainer?: HTMLDivElement;
    private _preloadAudio?: HTMLAudioElement;
    private _preloadedUri?: string;
    private _preloadedForQueueMediaId?: number;
    private _endedPollTimer?: ReturnType<typeof setInterval>;
    private _lastEndedTime = 0;
    private _browserActive = false;
    private _browserGeneration = 0;
    private _retryPlayGesture?: () => void;
    private _nativePlayRequest = 0;

    private _transitionSettings = createAtom<WebTransitionSettings>({
        ...DEFAULT_TRANSITIONS,
    });
    private _mixer = new TransitionMixer();
    private _outgoing?: HTMLAudioElement;
    private _promotionQueueId?: number;
    private _promotionUri?: string;
    private _preserveTailPause = false;
    private _blendStarted = false;
    private _transitionTimer?: ReturnType<typeof setInterval>;
    private _blendTimer?: ReturnType<typeof setTimeout>;
    private _preloadGeneration = 0;
    private _settingsInitialized = false;
    private _bounds = new Map<string, AudioBoundsResponse>();
    private _boundsPending = new Map<string, symbol>();
    private _boundsWaits = new Map<ReturnType<typeof setTimeout>, () => void>();
    private _freshAudioSource = false;
    private _outgoingEnd?: number;
    private _outgoingDeadline?: number;

    private _audioBounds(
        publicId: string,
        duration: number
    ): AudioBoundsResponse | undefined {
        const bounds = this._bounds.get(publicId);
        return bounds?.status === "ready" &&
            bounds.duration !== null &&
            bounds.end !== null &&
            Number.isFinite(bounds.start) &&
            Number.isFinite(bounds.end) &&
            bounds.start >= 0 &&
            bounds.start < bounds.end &&
            bounds.end <= duration + 0.1 &&
            Math.abs(bounds.duration - duration) < 0.25
            ? bounds
            : undefined;
    }

    private async _prepareBounds(publicId: string): Promise<void> {
        if (
            !this._browserActive ||
            !this._transitionSettings.get().enabled ||
            this._boundsPending.has(publicId)
        )
            return;
        const generation = this._browserGeneration;
        const ticket = Symbol();
        this._boundsPending.set(publicId, ticket);
        const isCurrent = (): boolean => {
            const queue = getRockIt().queueManager;
            return (
                this._browserActive &&
                generation === this._browserGeneration &&
                this._boundsPending.get(publicId) === ticket &&
                this._transitionSettings.get().enabled &&
                (queue.currentMedia?.publicId === publicId ||
                    queue.peekNextQueueItem()?.media.publicId === publicId)
            );
        };
        try {
            for (let attempt = 0; attempt < 6; attempt++) {
                if (!isCurrent()) return;
                const bounds = await fetchAudioBounds(publicId);
                if (!isCurrent() || !bounds || bounds.status === "unavailable")
                    return;
                if (bounds.status === "ready") {
                    const queue = getRockIt().queueManager;
                    const next = queue.peekNextQueueItem();
                    // Keep only metadata for the current pair; no unbounded browser cache.
                    for (const key of this._bounds.keys()) {
                        if (
                            key !== queue.currentMedia?.publicId &&
                            key !== next?.media.publicId
                        )
                            this._bounds.delete(key);
                    }
                    this._bounds.set(publicId, bounds);
                    return;
                }
                await new Promise<void>((resolve) => {
                    const timer = setTimeout((): void => {
                        this._boundsWaits.delete(timer);
                        resolve();
                    }, 1000);
                    this._boundsWaits.set(timer, resolve);
                });
            }
        } catch {
            // Optional metadata, including offline: preserve ordinary playback.
        } finally {
            if (this._boundsPending.get(publicId) === ticket)
                this._boundsPending.delete(publicId);
        }
    }

    constructor() {
        super();

        if (typeof window === "undefined") return;
        if (MediaPlayerManager.#instance) return MediaPlayerManager.#instance;

        this._audio = this._createAudio();

        this._video = document.createElement("video");
        this._video.preload = "metadata";
        this._video.setAttribute("playsInline", "");
        this._video.setAttribute("webkit-playsinline", "");

        this._video.onplaying = (): void => {
            if (this._video?.paused !== false) return;
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                "video"
            ) {
                this._video.pause();
                return;
            }
            this.confirmNativePlaying();
        };
        this._video.onemptied = this.reportNativePlaybackChange;
        this._video.onpause = (): void => {
            this.reportNativePlaybackChange();
            if (
                this._video?.paused &&
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                    "video"
            )
                this.onNativePaused();
        };
        this._video.onloadstart = (): void => {
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                "video"
            )
                this.onNativeLoadStart();
        };
        this._video.onloadedmetadata = this._video.ondurationchange =
            (): void => {
                if (
                    this._effectiveKind(
                        getRockIt().queueManager.currentMedia
                    ) === "video"
                )
                    this._publishDuration();
            };
        this._video.onloadeddata = (): void => {
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                "video"
            )
                this.onNativeLoaded();
        };
        this._video.ontimeupdate = (): void => {
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                "video"
            )
                return;
            this.onNativeTimeUpdate(this._video?.currentTime ?? 0);
        };
        this._video.onended = (): void => {
            this.reportNativePlaybackChange();
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                "video"
            )
                return;
            this.onNativeEnded();
        };
        this._video.onerror = (e): void => {
            // A failed picture must not skip otherwise playable background audio.
            if (!this._usesAudioForVideo()) this.onNativeError(e);
        };

        this._preloadAudio = this._createAudio();
        this._preloadAudio.preload = "metadata";
        this._preloadAudio.muted = true;
        this._preloadAudio.volume = 0;

        MediaPlayerManager.#instance = this;

        return MediaPlayerManager.#instance;
    }

    startBrowserLifecycle(): void {
        if (this._browserActive || typeof document === "undefined") return;
        this._browserActive = true;
        this._browserGeneration++;
        document.addEventListener("visibilitychange", this._handleVisibility);
        if (this._playingAtom.get()) {
            this._onPlayingStarted();
            if (document.hidden) this._startEndedPoll();
        }
    }

    stopBrowserLifecycle(): void {
        this._browserActive = false;
        this._browserGeneration++;
        this._nativePlayRequest++;
        this._preloadGeneration++;
        this._boundsPending.clear();
        this._bounds.clear();
        for (const [timer, resolve] of this._boundsWaits) {
            clearTimeout(timer);
            resolve();
        }
        this._boundsWaits.clear();
        if (this._transitionTimer) clearInterval(this._transitionTimer);
        this._transitionTimer = undefined;
        this._cancelTransition();
        this._preloadedUri = undefined;
        this._preloadedForQueueMediaId = undefined;
        this._preloadAudio?.pause();
        this._preloadAudio?.removeAttribute("src");
        this._preloadAudio?.load();
        if (typeof document !== "undefined")
            document.removeEventListener(
                "visibilitychange",
                this._handleVisibility
            );
        this._clearRetryPlayGesture();
        this._stopEndedPoll();
    }

    private _handleVisibility = (): void => {
        if (!this._browserActive) return;
        if (!document.hidden) {
            // WebKit may resume native decks before delivering suspended timers.
            this._expireTransition();
            if (this._preloadAudio)
                this._silenceInactiveAudio(this._preloadAudio);
        }
        if (this._usesAudioForVideo()) {
            if (document.hidden) this._switchToBackgroundAudio();
            else this._restoreForegroundVideo();
        }
        if (!document.hidden) {
            this.activateTransitionsOnGesture();
            void this.preloadNextTrack();
            this._stopEndedPoll();
        } else if (MediaPlayerManager._isiOS()) this._startEndedPoll();
    };

    private _createAudio(): HTMLAudioElement {
        const el = new Audio();
        el.preload = "metadata";
        el.onplaying = (): void => {
            if (el.paused) return;
            this._expireTransition();
            if (el !== this._audio) {
                this._silenceInactiveAudio(el);
                return;
            }
            if (
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                "audio"
            ) {
                el.pause();
                return;
            }
            this.confirmNativePlaying();
            if (!el.paused && this._playingAtom.get()) this._startBlend();
        };
        el.onemptied = this.reportNativePlaybackChange;
        el.onpause = (): void => {
            this.reportNativePlaybackChange();
            if (
                !el.paused ||
                el !== this._audio ||
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                    "audio"
            )
                return;
            this.onNativePaused();
            if (!this._preserveTailPause) this._cancelTransition();
            if (this._usesAudioForVideo()) this._video?.pause();
        };
        el.onloadstart = (): void => {
            if (
                el === this._audio &&
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                    "audio"
            )
                this.onNativeLoadStart();
        };
        el.onloadedmetadata = el.ondurationchange = (): void => {
            if (
                el === this._audio &&
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                    "audio"
            )
                this._publishDuration();
        };
        el.onloadeddata = (): void => {
            if (
                el === this._audio &&
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                    "audio"
            )
                this.onNativeLoaded();
        };
        el.ontimeupdate = (): void => {
            if (
                el !== this._audio ||
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                    "audio"
            )
                return;
            this.onNativeTimeUpdate(el.currentTime);
            this._transitionTick();
        };
        el.onended = (): void => {
            this.reportNativePlaybackChange();
            if (el === this._outgoing) {
                this._cancelTransition();
                return;
            }
            if (
                el !== this._audio ||
                this._effectiveKind(getRockIt().queueManager.currentMedia) !==
                    "audio"
            )
                return;
            const now = Date.now();
            if (now - this._lastEndedTime < 500) return;
            this._lastEndedTime = now;
            this._stopEndedPoll();
            this.onNativeEnded();
        };
        el.onerror = (error): void => {
            if (el === this._audio) {
                this._cancelTransition();
                if (this._mixer.has(el)) {
                    // A stream may support native playback but reject CORS or
                    // Web Audio routing. Retry once on a fresh native element;
                    // disconnecting a MediaElementSource cannot undo routing.
                    const uri = el.src,
                        position = el.currentTime;
                    el.pause();
                    this._mixer.reset(el, false);
                    el.removeAttribute("src");
                    el.load();
                    const native = this._createAudio();
                    const playbackId = this._playbackId;
                    this._audio = native;
                    native.volume =
                        this._volumeAtom.get() *
                        this.previewGain *
                        this.normalizationFactor(
                            getRockIt().queueManager.currentMedia
                        );
                    native.onloadedmetadata = (): void => {
                        if (
                            this._audio !== native ||
                            this._playbackId !== playbackId
                        )
                            return;
                        native.currentTime = position;
                        if (this._playRequested) this.play();
                    };
                    native.src = uri;
                    return;
                }
                this.onNativeError(error);
            }
        };
        el.onwaiting = (): void => {
            // An initial seek/play can emit waiting before the prepared deck
            // starts. Retain the tail until playing; abort only an audible mix.
            if (el === this._audio && this._blendStarted)
                this._cancelTransition();
        };
        return el;
    }

    setVolume(value: number): void {
        this.volume = value;
    }

    initializeTransitionSettings(): void {
        if (this._settingsInitialized || typeof window === "undefined") return;
        this._settingsInitialized = true;
        try {
            const raw: unknown = JSON.parse(
                window.localStorage.getItem("rockit-web-transitions-v1") ??
                    "null"
            );
            if (raw && typeof raw === "object") {
                const value = raw as Partial<WebTransitionSettings>;
                this.configureTransitions({
                    enabled: value.enabled === true,
                    maxSeconds:
                        typeof value.maxSeconds === "number"
                            ? value.maxSeconds
                            : 3.5,
                    preserveAlbum: value.preserveAlbum !== false,
                });
            }
        } catch {
            /* Storage is optional. */
        }
    }

    configureTransitions(settings: Partial<WebTransitionSettings>): boolean {
        const current = this._transitionSettings.get();
        const next = { ...current, ...settings };
        next.maxSeconds = Number.isFinite(next.maxSeconds)
            ? Math.max(0.1, next.maxSeconds)
            : 3.5;
        this._transitionSettings.set(next);
        this._cancelTransition();
        if (next.enabled) this.activateTransitionsOnGesture();
        if (typeof window !== "undefined") {
            try {
                window.localStorage.setItem(
                    "rockit-web-transitions-v1",
                    JSON.stringify(next)
                );
                return true;
            } catch {
                /* Settings remain active for this session if storage is unavailable. */
            }
        }
        return false;
    }

    activateTransitionsOnGesture(): void {
        if (this._transitionSettings.get().enabled) this._mixer.activate();
    }

    get transitionSettingsAtom(): ReadonlyAtom<WebTransitionSettings> {
        return this._transitionSettings.getReadonlyAtom();
    }

    protected override pauseForMediaChange(): void {
        this._preserveTailPause =
            this._promotionQueueId !== undefined &&
            this._promotionQueueId ===
                getRockIt().queueManager.currentQueueMediaId;
        try {
            super.pauseForMediaChange();
        } finally {
            this._preserveTailPause = false;
        }
    }

    override async setMedia(
        useSavedCurrentTime = false,
        remotePlaybackId?: string,
        remoteTimeMs = 0,
        isPlaybackOwner = false
    ): Promise<void> {
        if (
            this._outgoing &&
            (this._promotionQueueId !==
                getRockIt().queueManager.currentQueueMediaId ||
                (remotePlaybackId !== undefined &&
                    remotePlaybackId !== this._playbackId))
        )
            this._cancelTransition();
        await super.setMedia(
            useSavedCurrentTime,
            remotePlaybackId,
            remoteTimeMs,
            isPlaybackOwner
        );
    }

    override pause(): void {
        if (!this._preserveTailPause) this._cancelTransition();
        super.pause();
        if (this._transitionTimer) {
            clearInterval(this._transitionTimer);
            this._transitionTimer = undefined;
        }
    }

    override beginSeek(): void {
        this._cancelTransition();
        super.beginSeek();
    }

    override setCurrentTime(time: number, sendMessage = true): void {
        this._cancelTransition();
        super.setCurrentTime(time, sendMessage);
    }

    override endSeek(time: number): void {
        this._cancelTransition();
        super.endSeek(time);
    }

    private _cancelTransition(): void {
        const old = this._outgoing;
        this._outgoing = undefined;
        this._outgoingEnd = undefined;
        this._outgoingDeadline = undefined;
        this._promotionQueueId = undefined;
        this._promotionUri = undefined;
        this._blendStarted = false;
        if (this._blendTimer) clearTimeout(this._blendTimer);
        this._blendTimer = undefined;
        if (old) {
            old.muted = true;
            old.pause();
            this._mixer.reset(old, false);
            old.removeAttribute("src");
            old.load();
        }
        if (this._audio) this._mixer.reset(this._audio, true);
        if (old && this._transitionSettings.get().enabled)
            void this.preloadNextTrack();
    }

    private _silenceInactiveAudio(element: HTMLAudioElement): void {
        // Only a current transition tail may play beside the active deck.
        if (element === this._audio || element === this._outgoing) return;
        element.muted = true;
        element.pause();
        this._mixer.reset(element, false);
    }

    private _expireTransition(): void {
        const old = this._outgoing;
        if (
            old &&
            (old.ended ||
                old.currentTime >= (this._outgoingEnd ?? old.duration) ||
                (this._outgoingDeadline !== undefined &&
                    Date.now() >= this._outgoingDeadline))
        )
            this._cancelTransition();
    }

    private _startBlend(): void {
        this._expireTransition();
        const old = this._outgoing,
            current = this._audio;
        if (!old || !current || this._blendStarted) return;
        this._blendStarted = true;
        const remaining = (this._outgoingEnd ?? old.duration) - old.currentTime;
        if (!this._mixer.blend(old, current, remaining)) {
            this._cancelTransition();
            return;
        }
        const generation = this._browserGeneration;
        this._blendTimer = setTimeout(
            (): void => {
                if (
                    generation !== this._browserGeneration ||
                    this._outgoing !== old
                )
                    return;
                this._cancelTransition();
            },
            remaining * 1000 + 50
        );
    }

    private _transitionTick(): void {
        this._expireTransition();
        const audio = this._audio,
            settings = this._transitionSettings.get();
        if (
            !this._browserActive ||
            !audio ||
            audio.paused ||
            !settings.enabled ||
            !this._syncOwner ||
            !this._playRequested ||
            this._isSeeking ||
            this._loadingPlayback ||
            !this._mixer.running
        )
            return;
        const media = getRockIt().queueManager.currentMedia;
        if (!media || !isSong(media) || !this._mixer.has(audio)) return;
        if (getRockIt().queueManager.hasCurrentTimeBounds) return;
        const time = audio.currentTime,
            duration = audio.duration;
        if (!Number.isFinite(duration) || duration < 20) return;
        if (this._outgoing) {
            return;
        }
        const bounds = this._audioBounds(media.publicId, duration);
        const audibleEnd = bounds?.end ?? duration;
        const remaining = audibleEnd - time;
        if (remaining > settings.maxSeconds || remaining < 0.15) return;
        const queue = getRockIt().queueManager;
        const next = queue.peekNextQueueItem();
        if (
            !next ||
            next.startTimeMs != null ||
            next.endTimeMs != null ||
            next.queueMediaId === queue.currentQueueMediaId ||
            !isSong(next.media) ||
            !next.media.downloaded ||
            getRockIt().userManager.repeatModeAtom.get() === "ONE"
        )
            return;
        if (settings.preserveAlbum) {
            const a = getMediaAlbum(media),
                b = getMediaAlbum(next.media);
            if (a && b && a.publicId === b.publicId) return;
        }
        const incoming = this._preloadAudio;
        if (!incoming || !Number.isFinite(incoming.duration)) return;
        const nextBounds = this._audioBounds(
            next.media.publicId,
            incoming.duration
        );
        const intro = nextBounds?.start ?? 0;
        const seconds = transitionDuration(
            audibleEnd - (bounds?.start ?? 0),
            (nextBounds?.end ?? incoming.duration) - intro,
            settings.maxSeconds
        );
        if (
            remaining > seconds ||
            this._preloadedForQueueMediaId !== next.queueMediaId ||
            !this._preloadedUri ||
            incoming.readyState < 3 ||
            !this._mixer.has(incoming)
        )
            return;
        // Do not promote an element that would immediately stall on its intro.
        let buffered = false;
        for (let i = 0; i < incoming.buffered.length; i++) {
            if (
                incoming.buffered.start(i) <= intro + 0.05 &&
                incoming.buffered.end(i) >=
                    Math.min(intro + Math.max(4, seconds), incoming.duration)
            )
                buffered = true;
        }
        if (!buffered) return;
        if (Math.abs(incoming.currentTime - intro) > 0.05) {
            incoming.currentTime = intro;
            return; // Wait for the actual seek and data before promotion.
        }
        if (incoming.seeking) return;
        this._outgoingEnd = audibleEnd;
        this._outgoingDeadline = Date.now() + remaining * 1000;
        this._outgoing = audio;
        this._promotionQueueId = next.queueMediaId;
        this._promotionUri = this._preloadedUri;
        this._audio = incoming;
        this._preloadAudio = audio;
        incoming.muted = false;
        this._preloadedUri = undefined;
        this._preloadedForQueueMediaId = undefined;
        this._lastEndedTime = Date.now();
        // The normal base handoff owns queue identity, media-ended and the
        // server grant. Incoming remains silent/paused until that grant arrives.
        this.onNativeEnded();
    }

    // ===== Offline URI resolution =====

    private _usesAudioForVideo(
        media = getRockIt().queueManager.currentMedia
    ): boolean {
        return (
            MediaPlayerManager._isiOS() &&
            !!media &&
            isVideo(media) &&
            !!getMediaAudioUrl(media)
        );
    }

    protected override _effectiveKind(
        media: TPlayableMedia | undefined
    ): TMediaKind {
        // Use the video deck in the foreground for native A/V synchronization.
        // Switch to the audio deck before iOS backgrounds/suspends the page.
        return this._usesAudioForVideo(media) && document.hidden
            ? "audio"
            : super._effectiveKind(media);
    }

    protected override async afterMediaLoadedAsync(
        media: TPlayableMedia
    ): Promise<void> {
        if (!this._usesAudioForVideo(media) || this._audioOnlyAtom.get())
            return;
        const uri = getMediaAudioUrl(media);
        if (!uri || !this._audio) return;
        this.loadNativeSource("audio", uri);
    }

    private _syncVideoPicture(): void {
        // The video element is the foreground clock. Avoid starting it from
        // timeupdate, which is asynchronous and rejected by iOS autoplay rules.
    }

    private _connectForTransitions(
        element: HTMLAudioElement,
        audible: boolean
    ): HTMLAudioElement {
        try {
            element.crossOrigin = "use-credentials";
            this._mixer.connect(element, audible);
            return element;
        } catch (error) {
            console.error(
                "Transition routing unavailable; using native playback",
                error
            );
            element.pause();
            element.removeAttribute("src");
            element.load();
            const native = this._createAudio();
            native.muted = !audible;
            return native;
        }
    }

    private _switchToBackgroundAudio(): void {
        const video = this._video;
        const audio = this._audio;
        if (!video || !audio || video.paused || !this._playRequested) return;

        const position = video.currentTime;
        video.pause();
        audio.currentTime = position;
        this.playNative("audio");
    }

    private async _restoreForegroundVideo(): Promise<void> {
        const video = this._video;
        const audio = this._audio;
        if (!this._browserActive || !video || !audio || !this._playRequested)
            return;
        const generation = this._browserGeneration;
        const playbackId = this._playbackId;
        const queueId = getRockIt().queueManager.currentQueueMediaId;
        const media = getRockIt().queueManager.currentMedia;
        const isCurrent = (): boolean =>
            this._browserActive &&
            generation === this._browserGeneration &&
            playbackId === this._playbackId &&
            queueId === getRockIt().queueManager.currentQueueMediaId &&
            media === getRockIt().queueManager.currentMedia &&
            !document.hidden &&
            this._playRequested &&
            !this._audioOnlyAtom.get();
        if (!isCurrent()) return;
        const videoUri = media ? getMediaVideoUrl(media) : undefined;
        if (videoUri && video.src !== videoUri) {
            await this.loadNativeSource("video", videoUri);
            if (!isCurrent()) return;
            this._loadedVideoUri = videoUri;
        }
        if (!isCurrent()) return;
        video.currentTime = audio.currentTime;
        audio.pause();
        video.play().catch((): void => {
            /* WebKit may require an explicit tap to resume inline video. */
        });
    }

    protected override async resolveMediaUriAsync(
        media: TPlayableMedia,
        kind: TMediaKind
    ): Promise<string | undefined> {
        if (kind === "audio" && isSong(media)) {
            const offlineUrl = await resolveOfflineAudioUrl(
                media.publicId
            ).catch(() => null);
            if (offlineUrl) return offlineUrl;

            return getMediaAudioUrl(media);
        }

        return kind === "video"
            ? getMediaVideoUrl(media)
            : getMediaAudioUrl(media);
    }

    // ===== Platform primitives =====

    private _el(kind: TMediaKind): HTMLMediaElement | undefined {
        return kind === "video" ? this._video : this._audio;
    }

    protected override loadNativeSource(kind: TMediaKind, uri: string): void {
        if (kind === "audio") {
            const media = getRockIt().queueManager.currentMedia;
            const eligible =
                this._transitionSettings.get().enabled &&
                !!media &&
                isSong(media);
            const promotion =
                this._promotionQueueId ===
                    getRockIt().queueManager.currentQueueMediaId &&
                uri === this._promotionUri;
            if (promotion) {
                this._publishDuration();
                return;
            }
            this._freshAudioSource = true;
            if (eligible && media) void this._prepareBounds(media.publicId);
            this._cancelTransition();
            if (this._audio && this._mixer.has(this._audio) && !eligible) {
                this._audio.pause();
                this._mixer.reset(this._audio, false);
                this._audio.removeAttribute("src");
                this._audio.load();
                this._audio = this._createAudio();
            }
            if (this._audio && eligible && this._mixer.running) {
                this._audio = this._connectForTransitions(this._audio, true);
            }
        }
        const el = this._el(kind);
        if (!el) return;

        if (kind === "video" && this._video && !this._video.isConnected) {
            const root = document.getElementById("rockit-video-root");
            if (root) {
                root.appendChild(this._video);
            } else {
                document.body.appendChild(this._video);
            }
        }

        if (
            kind === "audio" &&
            this._preloadAudio &&
            (this._transitionSettings.get().enabled ||
                !this._mixer.has(this._preloadAudio)) &&
            this._preloadedUri === uri &&
            this._preloadedForQueueMediaId ===
                getRockIt().queueManager.currentQueueMediaId &&
            this._preloadAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
            // Reuse the buffered resource itself. Reassigning its URL to the old
            // deck discards that buffer and makes WebKit fetch the track again.
            const incoming = this._preloadAudio;
            this._audio = incoming;
            this._preloadAudio = el as HTMLAudioElement;
            incoming.muted = false;
            this._mixer.reset(incoming, true);
            this._mixer.reset(el as HTMLAudioElement, false);
            this._preloadedUri = undefined;
            this._preloadedForQueueMediaId = undefined;
            el.pause();
            el.removeAttribute("src");
            el.load();
            this._publishDuration();
            return;
        }

        this._durationAtom.set(0);
        el.src = uri;
        if (kind === "video") el.muted = false;
    }

    protected override clearNativeSource(kind: TMediaKind): void {
        const el = this._el(kind);
        if (!el) return;

        if (kind === "audio") {
            this._stopEndedPoll();
            this._cancelTransition();
        }

        if (this._effectiveKind(getRockIt().queueManager.currentMedia) === kind)
            this._durationAtom.set(0);
        el.pause();
        el.currentTime = 0;
        const hadContent = el.hasAttribute("src") || el.srcObject !== null;
        el.removeAttribute("src");
        el.srcObject = null;
        if (hadContent) el.load();
    }

    protected override playNative(kind: TMediaKind): void {
        const el = this._el(kind);
        if (!this._browserActive || !el) return;

        if (kind === "audio" && this._audio && this._mixer.has(this._audio))
            this._mixer.activate();

        this._publishDuration();
        const playbackId = this._playbackId;
        const generation = this._browserGeneration;
        const request = ++this._nativePlayRequest;
        const isCurrent = (): boolean =>
            this._browserActive &&
            generation === this._browserGeneration &&
            request === this._nativePlayRequest &&
            playbackId === this._playbackId &&
            el === this._el(kind) &&
            this._playRequested &&
            this._syncOwner &&
            this._effectiveKind(getRockIt().queueManager.currentMedia) === kind;
        el.play()
            .then((): void => {
                if (!isCurrent()) return;
                // Safari can deliver an older pause after the incoming deck starts,
                // or omit a fresh playing event when reusing a preloaded element.
                // Reconcile only the active element and playback occurrence.
                if (
                    playbackId === this._playbackId &&
                    el === this._el(kind) &&
                    this._effectiveKind(
                        getRockIt().queueManager.currentMedia
                    ) === kind &&
                    !el.paused &&
                    !el.ended
                ) {
                    this.confirmNativePlaying();
                    if (kind === "audio" && this._playingAtom.get())
                        this._startBlend();
                }
                if (
                    kind === "audio" &&
                    document.hidden &&
                    MediaPlayerManager._isiOS()
                ) {
                    this._startEndedPoll();
                }
            })
            .catch((err): void => {
                if (!isCurrent()) return;
                console.error(
                    `MediaPlayerManager: ${kind} play failed`,
                    err.name,
                    err.message
                );
                if (err.name === "NotAllowedError") {
                    this._retryPlayOnGesture(kind);
                }
            });
    }

    protected override pauseNative(kind: TMediaKind): void {
        this._el(kind)?.pause();
        if (!this._preserveTailPause) this._cancelTransition();
        if (kind === "audio" && this._usesAudioForVideo()) this._video?.pause();
    }

    protected override seekNative(kind: TMediaKind, sec: number): void {
        const el = this._el(kind);
        if (!el) return;
        if (
            kind === "audio" &&
            this._promotionQueueId ===
                getRockIt().queueManager.currentQueueMediaId &&
            sec === 0
        )
            return;
        if (
            kind === "audio" &&
            !this._preserveTailPause &&
            this._promotionQueueId !==
                getRockIt().queueManager.currentQueueMediaId
        )
            this._cancelTransition();
        if (kind === "audio" && this._freshAudioSource) {
            this._freshAudioSource = false;
            const media = getRockIt().queueManager.currentMedia;
            if (
                sec === 0 &&
                !getRockIt().queueManager.hasCurrentTimeBounds &&
                media &&
                isSong(media) &&
                this._syncOwner &&
                this._transitionSettings.get().enabled &&
                getRockIt().userManager.repeatModeAtom.get() !== "ONE"
            ) {
                sec =
                    this._audioBounds(media.publicId, el.duration)?.start ??
                    sec;
            }
        }
        el.currentTime = sec;
        if (kind === "audio") this._syncVideoPicture();
    }

    protected override getNativePosition(kind: TMediaKind): number {
        return this._el(kind)?.currentTime ?? 0;
    }

    private previewGain = 1;

    /** Temporary output attenuation, independent of the synced volume preference. */
    setPreviewDucking(active: boolean): void {
        this.previewGain = active ? 0.18 : 1;
        super.refreshLoudnessNormalization();
    }

    protected override setNativeVolume(kind: TMediaKind, vol: number): void {
        vol *= this.previewGain;
        const el = this._el(kind);
        if (!el) return;
        const factor = this.normalizationFactor(
            getRockIt().queueManager.currentMedia
        );
        if (kind === "audio" && this._audio && this._mixer.has(this._audio)) {
            // Each deck carries its own factor, so a crossfade blends two
            // normalized tracks; the master gain is the user's volume.
            el.volume = 1;
            this._mixer.normalize(this._audio, factor);
            this._mixer.volume(vol);
        } else el.volume = vol * factor;
    }

    protected override refreshLoudnessNormalization(): void {
        super.refreshLoudnessNormalization();
        this._normalizePreload();
    }

    /** A prepared next deck is audible as soon as a transition promotes it. */
    private _normalizePreload(): void {
        const preload = this._preloadAudio;
        const next = getRockIt().queueManager.peekNextQueueItem();
        if (
            !preload ||
            !next ||
            !this._mixer.has(preload) ||
            this._preloadedForQueueMediaId !== next.queueMediaId
        )
            return;
        this._mixer.normalize(preload, this.normalizationFactor(next.media));
    }

    protected override getNativeVolume(_kind: TMediaKind): number {
        // Elements play at volume × normalization; callers expect the user's value.
        return this._volumeAtom.get();
    }

    protected override isNativePaused(kind: TMediaKind): boolean {
        return this._el(kind)?.paused ?? true;
    }

    protected override _onPlayingStarted(): void {
        if (!this._browserActive) return;
        const generation = this._browserGeneration;
        if (this._transitionSettings.get().enabled && !this._transitionTimer) {
            this._transitionTimer = setInterval((): void => {
                if (generation === this._browserGeneration)
                    this._transitionTick();
            }, 250);
        }
        void this.preloadNextTrack();
    }

    async preloadNextTrack(): Promise<void> {
        if (!this._browserActive || this._outgoing) return;
        const generation = ++this._preloadGeneration;
        const browserGeneration = this._browserGeneration;
        const next = getRockIt().queueManager.peekNextQueueItem();
        const playbackId = this._playbackId;
        if (!next || !this._preloadAudio) return;
        if (!isSong(next.media) && !isVideo(next.media)) return;
        // Not on the server yet; it is being prepared there instead.
        if (!next.media.downloaded) return;

        let uri: string | undefined;
        if (isSong(next.media)) {
            const offline = await resolveOfflineAudioUrl(
                next.media.publicId
            ).catch(() => null);
            if (offline) uri = offline;
        }
        if (!uri) uri = getMediaAudioUrl(next.media);
        if (!uri) return;
        if (
            this._preloadedForQueueMediaId === next.queueMediaId &&
            this._preloadedUri === uri
        )
            return;

        if (
            !this._browserActive ||
            browserGeneration !== this._browserGeneration ||
            generation !== this._preloadGeneration ||
            playbackId !== this._playbackId ||
            next.queueMediaId !==
                getRockIt().queueManager.peekNextQueueItem()?.queueMediaId ||
            this._outgoing
        )
            return;
        if (
            this._transitionSettings.get().enabled &&
            this._mixer.running &&
            isSong(next.media)
        ) {
            this._preloadAudio = this._connectForTransitions(
                this._preloadAudio,
                false
            );
            this._preloadAudio.preload = "auto";
        } else {
            this._preloadAudio.preload = isSong(next.media)
                ? "auto"
                : "metadata";
        }
        this._silenceInactiveAudio(this._preloadAudio);
        this._preloadAudio.src = uri;
        this._preloadAudio.load();
        this._preloadedUri = uri;
        this._preloadedForQueueMediaId = next.queueMediaId;
        this._normalizePreload();
        if (isSong(next.media) && this._transitionSettings.get().enabled) {
            // Refresh source identity on each preparation, including after redownload.
            this._bounds.delete(next.media.publicId);
            void this._prepareBounds(next.media.publicId);
        }
    }

    private _retryPlayOnGesture(kind: TMediaKind): void {
        if (!this._browserActive) return;
        this._clearRetryPlayGesture();
        const playbackId = this._playbackId;
        const handler = (): void => {
            if (this._retryPlayGesture !== handler || !this._browserActive)
                return;
            this._clearRetryPlayGesture();
            const el = this._el(kind);
            if (
                el?.paused &&
                this._playRequested &&
                this._syncOwner &&
                this._playbackId === playbackId &&
                this._effectiveKind(getRockIt().queueManager.currentMedia) ===
                    kind
            ) {
                el.play().catch((err): void =>
                    console.error("MediaPlayerManager: retry play failed", err)
                );
            }
        };
        this._retryPlayGesture = handler;
        document.addEventListener("pointerup", handler, { once: true });
        document.addEventListener("keydown", handler, { once: true });
    }

    private _clearRetryPlayGesture(): void {
        if (!this._retryPlayGesture) return;
        document.removeEventListener("pointerup", this._retryPlayGesture);
        document.removeEventListener("keydown", this._retryPlayGesture);
        this._retryPlayGesture = undefined;
    }

    private _startEndedPoll(): void {
        if (
            !this._browserActive ||
            !MediaPlayerManager._isiOS() ||
            this._endedPollTimer
        )
            return;

        const generation = this._browserGeneration;
        this._endedPollTimer = setInterval((): void => {
            if (!this._browserActive || generation !== this._browserGeneration)
                return;
            const el = this._audio;
            if (!el || el.paused || !el.duration || isNaN(el.duration)) return;

            if (el.currentTime >= el.duration - 0.3) {
                const now = Date.now();
                if (now - this._lastEndedTime < 500) return;
                this._lastEndedTime = now;
                this._stopEndedPoll();
                this.onNativeEnded();
            }
        }, 1000);
    }

    private _stopEndedPoll(): void {
        if (this._endedPollTimer) {
            clearInterval(this._endedPollTimer);
            this._endedPollTimer = undefined;
        }
    }

    // ===== Web-only DOM helpers (consumed by the player UI / iOS unlock) =====

    get audioElement(): HTMLAudioElement | undefined {
        return this._audio;
    }

    get videoElement(): HTMLVideoElement | undefined {
        return this._video;
    }

    getVideoElementContainer(): HTMLDivElement | null {
        if (!this._videoContainer) {
            this._videoContainer = document.createElement("div");
            this._videoContainer.id = "rockit-video-container";
            this._videoContainer.className = "absolute inset-0 h-full w-full";
            this._videoContainer.style.display = "none";
        }
        return this._videoContainer;
    }

    attachVideoToContainer(container: HTMLElement): void {
        if (!this._video) return;
        container.appendChild(this._video);
        this._video.style.display = "block";
        this._video.style.position = "absolute";
        this._video.style.inset = "0";
        this._video.style.width = "100%";
        this._video.style.height = "100%";
        this._video.style.maxWidth = "100%";
        this._video.style.maxHeight = "100%";
        this._video.style.objectFit = "contain";
        this._syncVideoPicture();
    }

    detachVideoFromContainer(container: HTMLElement): void {
        if (this._video?.parentElement !== container) return;
        const root = document.getElementById("rockit-video-root");
        if (root) root.appendChild(this._video);
    }
}
