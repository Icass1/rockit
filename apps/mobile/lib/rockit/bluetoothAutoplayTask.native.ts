import { bluetoothAutoplayManager } from "@/lib/managers/bluetoothAutoplayManager";
import { backgroundTimers } from "@/lib/rockit/backgroundTimers";
import { rockIt } from "@/lib/rockit/rockIt";
import { getSession } from "@/lib/session";
import { mediaStorage } from "@/lib/storage/mediaStorage";
import { syncManager } from "@/lib/syncManager";

export const BLUETOOTH_AUTOPLAY_TASK = "RockItBluetoothAutoplay";

// Native keeps its foreground service only while playing, so report back
// once audio is actually running rather than when play() is requested.
const PLAYBACK_START_TIMEOUT_MS = 10_000;

/**
 * Headless task started by the Android media service when a Bluetooth device
 * connects. It starts the app without UI, so it also works while locked.
 */
export function runBluetoothAutoplay(): Promise<void> {
    // The screen is usually off here, so ordinary JS timers would never fire.
    return backgroundTimers.run(startPlayback);
}

async function startPlayback(): Promise<void> {
    try {
        await mediaStorage.init();
        await syncManager.init();
        const session = await getSession();
        if (!session) return;
        await rockIt.init(session);
        if (await bluetoothAutoplayManager.run()) await waitForPlayback();
    } catch {
        // Nothing can be shown without UI; opening the app retries startup.
    }
}

function waitForPlayback(): Promise<void> {
    const playing = rockIt.mediaPlayerManager.playingAtom;
    if (playing.get()) return Promise.resolve();
    return new Promise((resolve) => {
        const done = (): void => {
            clearTimeout(timer);
            unsubscribe();
            resolve();
        };
        const timer = setTimeout(done, PLAYBACK_START_TIMEOUT_MS);
        const unsubscribe = playing.listen((value) => {
            if (value) done();
        });
    });
}
