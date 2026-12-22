"use client";

import {
    startTransition,
    useContext,
    useEffect,
    useState,
    type JSX,
    type ReactNode,
} from "react";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { useDeviceBoot } from "@/components/Device/deviceBootContext";

/**
 * In the app shell, mounts the app once the device's copy is in memory, so its
 * first frame already has the data. The mount is a transition: React then
 * paints before running the app's effects (sockets, queue, managers), which a
 * mount caused by a store update would run first. Elsewhere it does nothing.
 */
export default function DeviceFirstFrame({
    children,
}: {
    children: ReactNode;
}): JSX.Element | null {
    const fromShell = useDeviceBoot() !== null;
    const client = useContext(SyncClientContext);
    const [ready, setReady] = useState(!fromShell);
    useEffect(() => {
        if (ready || !client) return;
        return client.status.subscribe((status) => {
            if (status.phase !== "loading")
                startTransition(() => setReady(true));
        });
    }, [client, ready]);
    return ready ? <>{children}</> : null;
}
