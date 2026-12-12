import { useEffect, useRef, useState } from "react";
import * as SecureStore from "expo-secure-store";

const storageKey = "rockit-lyrics-continuous-highlight";
let writes = Promise.resolve();

export function useLyricHighlightPreference() {
    const [continuous, setContinuous] = useState(false);
    const changed = useRef(false);
    useEffect(() => {
        let cancelled = false;
        void writes
            .then(() => SecureStore.getItemAsync(storageKey))
            .then((value) => {
                if (!cancelled && !changed.current)
                    setContinuous(value === "true");
            })
            .catch(() => {
                // Keep the default if device storage is unavailable.
            });
        return () => {
            cancelled = true;
        };
    }, []);

    function save(value: boolean) {
        changed.current = true;
        setContinuous(value);
        writes = writes
            .then(() => SecureStore.setItemAsync(storageKey, String(value)))
            .catch(() => {
                // Keep the selected mode in memory if persistence fails.
            });
    }
    return [continuous, save] as const;
}
