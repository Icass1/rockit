import type { JSX, ReactNode } from "react";
import { getUserInServer } from "@/lib/getUserInServer";
import { getInitialQueue } from "@/lib/server/playback";
import { getShellSnapshot, isSnapshotRequest } from "@/lib/server/snapshot";
import AppClientLayout from "@/components/Layout/AppClientLayout";

export default async function AppLayout({
    children,
}: {
    children: ReactNode;
}): Promise<JSX.Element> {
    const user = await getUserInServer();
    const signedIn = user !== undefined && user !== "offline";
    const [queue, snapshot] = await Promise.all([
        signedIn ? getInitialQueue() : undefined,
        isSnapshotRequest().then((requested) =>
            requested && signedIn ? getShellSnapshot() : undefined
        ),
    ]);
    return (
        <AppClientLayout
            session={signedIn ? user : undefined}
            queue={queue}
            snapshot={snapshot}
        >
            {children}
        </AppClientLayout>
    );
}
