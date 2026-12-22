"use client";

import { useCallback, useSyncExternalStore } from "react";

type Source<T> = {
    get(): T;
    listen(listener: () => void): () => void;
};

interface PlaybackRuntime {
    queueManager: {
        currentListAtom: Source<string | undefined>;
        currentMediaAtom: Source<{ publicId: string } | undefined>;
        playCollection(id: string): Promise<void>;
    };
    mediaPlayerManager: {
        playingAtom: Source<boolean>;
        togglePlayPauseOrSetMedia(): void;
    };
}

// One subscription per runtime, independent of the number of visible cards.
// Only cards for the previous and next active IDs need a new snapshot.
export function createPlaybackTargets(runtime: PlaybackRuntime) {
    const listeners = new Map<string, Set<() => void>>();
    let stop: (() => void) | undefined;
    let active = new Set<string>();
    const refresh = (): void => {
        const { queueManager, mediaPlayerManager } = runtime;
        const previous = active;
        active = new Set();
        if (mediaPlayerManager.playingAtom.get()) {
            const media = queueManager.currentMediaAtom.get()?.publicId;
            const list = queueManager.currentListAtom.get();
            if (media) active.add("media:" + media);
            if (list) active.add("list:" + list);
        }
        for (const key of new Set([...previous, ...active])) {
            if (previous.has(key) !== active.has(key))
                listeners.get(key)?.forEach((fn) => fn());
        }
    };
    function subscribe(key: string, fn: () => void) {
        if (!stop) {
            const { queueManager, mediaPlayerManager } = runtime;
            const off = [
                queueManager.currentListAtom.listen(refresh),
                queueManager.currentMediaAtom.listen(refresh),
                mediaPlayerManager.playingAtom.listen(refresh),
            ];
            stop = () => off.forEach((unlisten) => unlisten());
            refresh();
        }
        const group = listeners.get(key) ?? new Set<() => void>();
        listeners.set(key, group);
        group.add(fn);
        return () => {
            group.delete(fn);
            if (!group.size) listeners.delete(key);
            if (!listeners.size) {
                stop?.();
                stop = undefined;
                active.clear();
            }
        };
    }
    function usePlaying(id?: string | null, collection = false) {
        const key = id ? (collection ? "list:" : "media:") + id : "";
        return useSyncExternalStore(
            useCallback(
                (fn: () => void) => (key ? subscribe(key, fn) : () => {}),
                [key]
            ),
            () => active.has(key),
            () => false
        );
    }
    function toggleCurrent(id?: string | null, collection = false): boolean {
        if (!id) return false;
        const { queueManager, mediaPlayerManager } = runtime;
        if (
            (collection
                ? queueManager.currentListAtom.get()
                : queueManager.currentMediaAtom.get()?.publicId) !== id
        )
            return false;
        mediaPlayerManager.togglePlayPauseOrSetMedia();
        return true;
    }
    function playCollection(id: string): void {
        if (!toggleCurrent(id, true))
            void runtime.queueManager.playCollection(id);
    }
    return { usePlaying, toggleCurrent, playCollection };
}
