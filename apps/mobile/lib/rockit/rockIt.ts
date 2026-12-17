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
import { Http } from "@/lib/http";
import { BookmarkManager } from "@/lib/managers/bookmarkManager";
import { LockScreenManager } from "@/lib/managers/lockScreenManager";
import { MediaPlayerManager } from "@/lib/managers/mediaPlayerManager";
import { PlayerUIManager } from "@/lib/managers/playerUIManager";
import { QueueManager } from "@/lib/managers/queueManager";
import { userManager } from "@/lib/managers/userManager";
import { vocabularyManager } from "@/lib/managers/vocabularyManager";
import { mediaStorage } from "@/lib/storage/mediaStorage";
import { syncManager } from "@/lib/syncManager";
import { toasterManager } from "@/lib/toasterManager";
import { webSocketManager } from "@/lib/webSocketManager";

/** Likes live in the synced copy: read ``useIsLiked`` and write ``useLikeCommands``. */
class MediaManager {
    getMedia(publicId: string): Promise<HttpResult<MediaResponse>> {
        return Http.getMediaAsync(publicId);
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
    http = Http;
    /** Offline playback: what the shared queue generation asks this platform. */
    queuePlatform = {
        isOffline: (): boolean => !syncManager.isOnline(),
        isSavedOffline: (publicId: string): Promise<boolean> =>
            mediaStorage.hasMedia(publicId),
    };

    private _initialized = false;
    private _username?: string;
    private _generation = 0;
    private _initializing?: Promise<void>;

    async init(session?: SessionResponse): Promise<void> {
        if (session && this._username && session.username !== this._username)
            this.stop();
        if (session) {
            this.userManager.seedSession(session);
            this._username = session.username;
        }
        if (this._initialized) return;
        if (this._initializing) return this._initializing;
        const generation = this._generation;
        const initialize = async () => {
            this.playerUIManager.initializeArtworkMode();
            this.friendManager.start();
            this.sharingManager.start();
            this.navigationPinsManager.start();
            this.notificationInbox.start();
            this.listenTogetherManager.start();
            void this.webSocketManager.init();
            this.mediaPlayerManager.init();
            this.bookmarkManager.start();
            await this.userManager.init();
            if (generation !== this._generation) return;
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
        this._initialized = false;
        this._username = undefined;
    }
}

export const rockIt = new RockIt();

setRockIt(rockIt);
