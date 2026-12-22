"use client";

import { useEffect } from "react";
import { afterFirstPaint } from "@/lib/device/firstPaint";
import { saveShellOffline } from "@/lib/offline/db";
import { rockIt } from "@/lib/rockit/rockIt";
import { useDeviceBoot } from "@/components/Device/deviceBootContext";
import { usePlaybackServices } from "@/components/providers/PlaybackProvider";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useSession } from "@/components/providers/SessionProvider";

const SAVE_DELAY_MS = 1000;

/** Keeps the queue and pins on this device for the next start of the shell. */
export default function DeviceStateRecorder(): null {
    const boot = useDeviceBoot();
    const username = useSession()?.username;
    const { queueManager } = usePlaybackServices();
    const { navigationPinsManager } = useRuntimeServices();

    // The shell starts in the last language and texts this device saw.
    useEffect(() => {
        if (!boot) return;
        return afterFirstPaint(() => void rockIt.vocabularyManager.init());
    }, [boot]);

    useEffect(() => {
        if (!username) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const save = (): void => {
            timer = undefined;
            const pinsLoaded =
                navigationPinsManager.statusAtom.get() === "ready";
            void saveShellOffline(username, {
                queue: queueManager.snapshot() ?? boot?.queue,
                pins: pinsLoaded
                    ? navigationPinsManager.pinsAtom.get()
                    : (boot?.pins ?? []),
            }).catch(() => undefined);
        };
        const schedule = (): void => {
            timer ??= setTimeout(save, SAVE_DELAY_MS);
        };
        const stops = [
            queueManager.queueAtom.listen(schedule),
            queueManager.currentQueueMediaIdAtom.listen(schedule),
            navigationPinsManager.pinsAtom.listen(schedule),
            navigationPinsManager.statusAtom.listen(schedule),
        ];
        schedule();
        return () => {
            clearTimeout(timer);
            stops.forEach((stop) => stop());
        };
    }, [boot, navigationPinsManager, queueManager, username]);
    return null;
}
