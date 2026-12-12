"use client";

import { useState, useSyncExternalStore } from "react";

const storageKey = "rockit-lyrics-continuous-highlight";
const changeEvent = "rockit-lyrics-highlight-change";

function readPreference(): boolean {
    try {
        return window.localStorage.getItem(storageKey) === "true";
    } catch {
        return false;
    }
}

function subscribe(notify: () => void): () => void {
    function onStorage(event: StorageEvent) {
        if (event.key === storageKey || event.key === null) notify();
    }
    window.addEventListener(changeEvent, notify);
    window.addEventListener("storage", onStorage);
    return () => {
        window.removeEventListener(changeEvent, notify);
        window.removeEventListener("storage", onStorage);
    };
}

export function useLyricHighlightPreference() {
    const saved = useSyncExternalStore(subscribe, readPreference, () => false);
    const [temporary, setTemporary] = useState<boolean>();
    function setContinuous(value: boolean) {
        try {
            window.localStorage.setItem(storageKey, String(value));
            setTemporary(undefined);
            window.dispatchEvent(new Event(changeEvent));
        } catch {
            setTemporary(value);
        }
    }
    return [temporary ?? saved, setContinuous] as const;
}
