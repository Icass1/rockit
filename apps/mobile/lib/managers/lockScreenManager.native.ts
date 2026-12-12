import {
    getMediaArtists,
    getMediaDuration,
    getMediaSubtitle,
    getRockIt,
    type TPlayableMedia,
} from "@rockit/shared";
import {
    AudioIntegrationService,
    type LockScreenMetadata,
} from "@/lib/audio/AudioIntegration";
import {
    NativeMediaBridge,
    type AutoQueueItem,
} from "@/lib/audio/NativeMediaBridge";
import { bluetoothAutoplayManager } from "@/lib/managers/bluetoothAutoplayManager";
import { rockIt } from "@/lib/rockit/rockIt";

// NativeMediaBridge expects durations in milliseconds; getMediaDuration()
// returns seconds, so every value crossing that bridge must be converted.
function toDurationMs(seconds: number | undefined): number {
    return Math.round((seconds ?? 0) * 1000);
}

function lockScreenMetadata(media: TPlayableMedia): LockScreenMetadata {
    return {
        title: media.name,
        artist: getMediaArtists(media)
            .map((artist) => artist.name)
            .join(", "),
        albumTitle: getMediaSubtitle(media),
        artworkUrl: media.imageUrl,
        duration: getMediaDuration(media),
    };
}

/**
 * Bridges the shared player/queue atoms to the OS lock-screen / Android-Auto
 * integrations. Replaces the React `useEffect` wiring that used to live in
 * PlayerContext with plain atom subscriptions registered once at startup.
 */
export class LockScreenManager {
    private _initialized = false;
    private readonly subscriptions: (() => void)[] = [];

    init(): void {
        if (this._initialized) return;
        this._initialized = true;

        const player = rockIt.mediaPlayerManager;
        const queue = getRockIt().queueManager;

        // Lock-screen transport commands → player actions
        AudioIntegrationService.setCallbacks({
            onPlay: () => player.play(),
            onPause: () => player.pause(),
            onSeekForward: (seconds) =>
                player.setCurrentTime(player.currentTime + seconds, true),
            onSeekBackward: (seconds) =>
                player.setCurrentTime(
                    Math.max(0, player.currentTime - seconds),
                    true
                ),
            onNextTrack: () => queue.skipForward(),
            onPreviousTrack: () => queue.skipBack(),
            onHeadsetConnect: () => {},
            onHeadsetDisconnect: () => player.pause(),
        });

        // Android Auto transport commands → player actions
        NativeMediaBridge.setup({
            onBluetoothConnected: () =>
                bluetoothAutoplayManager.connectionChanged(),
            onBluetoothDisconnected: () => {
                bluetoothAutoplayManager.connectionChanged();
                player.pause();
            },
            onAutoPlay: () => player.play(),
            onAutoPause: () => player.pause(),
            onAutoStop: () => {
                player.stopAndClear();
                queue.clearCurrentMedia();
            },
            onAutoNext: () => queue.skipForward(),
            onAutoPrevious: () => queue.skipBack(),
            onAutoSeekTo: (seconds) => player.setCurrentTime(seconds, true),
            onAutoSkipToIndex: (index) => {
                const item = queue.queue[index];
                if (item) {
                    queue.setQueueMediaId(item.queueMediaId);
                    player.play();
                }
            },
            onAudioOutputChanged: () => player.pause(),
        });
        bluetoothAutoplayManager.start(() => player.play());

        // Current media → lock-screen metadata + Android Auto now-playing
        this.subscriptions.push(
            queue.currentMediaAtom.subscribe((): void => {
                const media = queue.currentMedia;
                if (media) {
                    AudioIntegrationService.setLockScreenActive(
                        true,
                        lockScreenMetadata(media),
                        { showSeekForward: false, showSeekBackward: false }
                    );
                    NativeMediaBridge.updateNowPlaying(
                        media.name,
                        getMediaArtists(media)
                            .map((artist) => artist.name)
                            .join(", "),
                        getMediaSubtitle(media),
                        media.imageUrl,
                        toDurationMs(getMediaDuration(media))
                    );
                } else {
                    AudioIntegrationService.setLockScreenActive(false);
                }
            })
        );

        // Playback state (playing + position) → OS controls
        const pushPlaybackState = (): void => {
            const isPlaying = player.playingAtom.get();
            const time = player.currentTime;
            AudioIntegrationService.updatePlaybackState(isPlaying, time);
            NativeMediaBridge.updatePlaybackState(
                isPlaying,
                Math.round(time * 1000)
            );
        };
        this.subscriptions.push(
            player.playingAtom.subscribe(pushPlaybackState)
        );

        // currentTimeAtom ticks ~4x/sec (see mediaPlayerManager's
        // updateInterval); pushing every tick rebuilds the Android
        // notification + queue that often, which is unnecessary churn — the
        // OS extrapolates position between updates, so once a second is
        // plenty and cuts down on background binder/notification load.
        const POSITION_PUSH_INTERVAL_MS = 1000;
        let lastPositionPushAt = 0;
        this.subscriptions.push(
            player.currentTimeAtom.subscribe(() => {
                const now = Date.now();
                if (now - lastPositionPushAt < POSITION_PUSH_INTERVAL_MS)
                    return;
                lastPositionPushAt = now;
                pushPlaybackState();
            })
        );

        // Queue → Android Auto browsable queue
        this.subscriptions.push(
            queue.queueAtom.subscribe((): void => {
                const autoQueue: AutoQueueItem[] = queue.queue.map((item) => ({
                    mediaId: item.media.publicId,
                    title: item.media.name,
                    artist: getMediaArtists(item.media)
                        .map((artist) => artist.name)
                        .join(", "),
                    album: getMediaSubtitle(item.media),
                    artworkUrl: item.media.imageUrl,
                    duration: toDurationMs(getMediaDuration(item.media)),
                }));
                const currentIndex = queue.queue.findIndex(
                    (item) => item.queueMediaId === queue.currentQueueMediaId
                );
                NativeMediaBridge.updateQueue(autoQueue, currentIndex);
            })
        );
    }

    destroy(): void {
        bluetoothAutoplayManager.stop();
        this.subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
        void AudioIntegrationService.setLockScreenActive(false);
        NativeMediaBridge.dispose();
        this._initialized = false;
    }
}
