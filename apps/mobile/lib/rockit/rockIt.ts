import { playerArtworkPreference } from "@/platform/playerArtworkPreference";
import { subscribeToResume } from "@/platform/resume";
import {
    FriendManager,
    HttpResult,
    LibraryPlaybackManager,
    ListenTogetherManager,
    MediaResponse,
    NavigationPinsManager,
    NotificationInbox,
    RecommendationArtworkManager,
    setRockIt,
    SharingManager,
    StationManager,
    type SessionResponse,
} from "@rockit/shared";
import { atom } from "nanostores";
import { Http } from "@/lib/http";
import { BookmarkManager } from "@/lib/managers/bookmarkManager";
import { LockScreenManager } from "@/lib/managers/lockScreenManager";
import { MediaPlayerManager } from "@/lib/managers/mediaPlayerManager";
import { PlayerUIManager } from "@/lib/managers/playerUIManager";
import { QueueManager } from "@/lib/managers/queueManager";
import { SharedMediaLinkManager } from "@/lib/managers/sharedMediaLinkManager";
import { userManager } from "@/lib/managers/userManager";
import { vocabularyManager } from "@/lib/managers/vocabularyManager";
import { toasterManager } from "@/lib/toasterManager";
import { webSocketManager } from "@/lib/webSocketManager";

class MediaManager {
    likedMediaAtom = atom<string[]>([]);

    getMedia(publicId: string): Promise<HttpResult<MediaResponse>> {
        return Http.getMediaAsync(publicId);
    }

    async fetchLikedMedia(): Promise<void> {
        const session = userManager.sessionAtom.get();
        if (!session) return;
        const result = await Http.getLikedMedia();
        if (userManager.sessionAtom.get() === session && result.isOk())
            this.likedMediaAtom.set(result.result.media);
    }
    private readonly liking = new Set<string>();
    async toggleLikeMedia(publicId: string): Promise<void> {
        if (this.liking.has(publicId)) return;
        const session = userManager.sessionAtom.get();
        if (!session) return;
        this.liking.add(publicId);
        try {
            const isLiked = this.likedMediaAtom.get().includes(publicId);
            const response = isLiked
                ? await Http.unlikeMedia(publicId)
                : await Http.likeMediaAsync({ publicIds: [publicId] });
            if (userManager.sessionAtom.get() !== session) return;
            if (!response.isOk()) {
                toasterManager.notifyError(vocabularyManager.vocabulary.ERROR);
                return;
            }
            const current = this.likedMediaAtom.get();
            this.likedMediaAtom.set(
                isLiked
                    ? current.filter((id) => id !== publicId)
                    : current.includes(publicId)
                      ? current
                      : [...current, publicId]
            );
        } catch {
            if (userManager.sessionAtom.get() === session)
                toasterManager.notifyError(vocabularyManager.vocabulary.ERROR);
        } finally {
            this.liking.delete(publicId);
        }
    }
}

class RockIt {
    mediaManager = new MediaManager();
    libraryPlaybackManager = new LibraryPlaybackManager();
    stationManager = new StationManager(() => this);
    notificationInbox = new NotificationInbox(() => ({
        ...this,
        onReset: () => toasterManager.clear(),
    }));
    navigationPinsManager = new NavigationPinsManager(() => this);
    sharingManager = new SharingManager(() => this);
    friendManager = new FriendManager(() => this);
    listenTogetherManager = new ListenTogetherManager(() => ({
        ...this,
        subscribeToResume: subscribeToResume,
    }));
    recommendationArtworkManager = new RecommendationArtworkManager(Http);
    bookmarkManager = new BookmarkManager();
    // `toasterManager` kept for existing consumers; `notificationManager` is the
    // slot the shared base managers use.
    toasterManager = toasterManager;
    notificationManager = toasterManager;
    webSocketManager = webSocketManager;
    vocabularyManager = vocabularyManager;
    userManager = userManager;
    queueManager = new QueueManager();
    mediaPlayerManager = new MediaPlayerManager();
    playerUIManager = new PlayerUIManager(playerArtworkPreference);
    lockScreenManager = new LockScreenManager();
    sharedMediaLinkManager = new SharedMediaLinkManager(() => this);
    http = Http;

    private _initialized = false;
    private _username?: string;
    private _guest = false;
    private _generation = 0;
    private _initializing?: Promise<void>;

    async init(session?: SessionResponse): Promise<void> {
        if (
            session &&
            (this._guest ||
                (this._username && session.username !== this._username))
        )
            this.stop();
        if (session) {
            this.userManager.seedSession(session);
            this._username = session.username;
        }
        return this.startAsync();
    }

    /** Start only the local queue and player, for shared links without an account. */
    async initGuest(): Promise<void> {
        this.stop();
        this._guest = true;
        return this.startAsync();
    }

    private async startAsync(): Promise<void> {
        if (this._initialized) return;
        if (this._initializing) return this._initializing;
        const generation = this._generation;
        const initialize = async () => {
            this.playerUIManager.initializeArtworkMode();
            if (this._guest) {
                this.mediaPlayerManager.init();
                await this.queueManager.init();
                if (generation !== this._generation) return;
                this.lockScreenManager.init();
                this._initialized = true;
                return;
            }
            this.friendManager.start();
            this.sharingManager.start();
            this.navigationPinsManager.start();
            this.notificationInbox.start();
            this.listenTogetherManager.start();
            void this.webSocketManager.init();
            this.mediaPlayerManager.init();
            this.bookmarkManager.init();
            await this.userManager.init();
            if (generation !== this._generation) return;
            void this.mediaManager.fetchLikedMedia();
            await this.queueManager.init();
            if (generation !== this._generation) return;
            this.lockScreenManager.init();
            this._initialized = true;
        };
        const pending = initialize()
            .catch((error: unknown) => {
                if (generation === this._generation) this.stop();
                throw error;
            })
            .finally(() => {
                if (this._initializing === pending)
                    this._initializing = undefined;
            });
        this._initializing = pending;
        return pending;
    }
    stop(): void {
        this._generation++;
        this._initializing = undefined;
        this.sharedMediaLinkManager.stop();
        // The next shell opens the player itself; it must not start open.
        this.playerUIManager.hide();
        this.friendManager.stop();
        this.sharingManager.stop();
        this.navigationPinsManager.stop();
        this.notificationInbox.stop();
        this.listenTogetherManager.stop();
        this.webSocketManager.stop();
        this.bookmarkManager.stop();
        this.stationManager.clearStation();
        this.mediaPlayerManager.stopAndClear();
        this.mediaPlayerManager.stopSynchronization();
        this.queueManager.reset();
        this.lockScreenManager.destroy();
        this.userManager.stop();
        this.mediaManager.likedMediaAtom.set([]);
        this._initialized = false;
        this._username = undefined;
        this._guest = false;
    }
}

export const rockIt = new RockIt();

setRockIt(rockIt);
