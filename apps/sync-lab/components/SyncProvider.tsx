"use client";

import { useEffect, useState, type JSX, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { currentViewer, getSyncClient, signOut } from "@/runtime/syncRuntime";
import { useStore } from "@nanostores/react";
import type { RockitSyncViewer } from "@/models/types/syncMutations";
import { SyncClientContext, SyncViewerContext } from "@/hooks/useSync";
import type { SyncClient } from "@/lib/sync/syncClient";
import { StatusBar } from "@/components/StatusBar";

/** Starts the signed-in user's sync client and gates the app on its first copy. */
export function SyncProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const router = useRouter();
    // Created after mount: the server and the first client render show the shell.
    const [session, setSession] = useState<{
        client: SyncClient;
        viewer: RockitSyncViewer;
    } | null>(null);

    useEffect(() => {
        const client = getSyncClient();
        const viewer = currentViewer();
        if (!client || !viewer) router.push("/login");
        else setSession({ client, viewer });
    }, [router]);

    if (!session) return <Shell />;
    return (
        <SyncClientContext.Provider value={session.client}>
            <SyncViewerContext.Provider value={session.viewer}>
                <Gate client={session.client}>{children}</Gate>
            </SyncViewerContext.Provider>
        </SyncClientContext.Provider>
    );
}

function Gate({
    client,
    children,
}: {
    client: SyncClient;
    children: ReactNode;
}): JSX.Element {
    const router = useRouter();
    const status = useStore(client.status);

    useEffect(() => {
        if (status.phase !== "unauthorized") return;
        void signOut().then(() => router.push("/login"));
    }, [status.phase, router]);

    if (status.phase === "loading") return <Shell />;
    if (!status.hasData)
        return <FirstSync progress={status.progress} phase={status.phase} />;
    return (
        <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 p-4 pb-20 md:p-8">
            <header className="flex items-center justify-between gap-4">
                <Link
                    href="/"
                    className="text-lg font-semibold focus-visible:underline focus-visible:outline-none"
                >
                    Rockit <span className="text-pink-500">sync lab</span>
                </Link>
                <button
                    type="button"
                    onClick={() =>
                        void signOut().then(() => router.push("/login"))
                    }
                    className="rounded-md px-3 py-1.5 text-sm text-neutral-400 hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
                >
                    Sign out
                </button>
            </header>
            {children}
            <StatusBar />
        </div>
    );
}

function Shell(): JSX.Element {
    return (
        <div
            className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-8"
            aria-hidden
        >
            <div className="skeleton h-7 w-48" />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className="skeleton aspect-square" />
                ))}
            </div>
        </div>
    );
}

function FirstSync({
    progress,
    phase,
}: {
    progress: number;
    phase: string;
}): JSX.Element {
    const percent = Math.round(progress * 100);
    const label =
        phase === "offline"
            ? "Waiting for the server…"
            : phase === "error"
              ? "The sync server is unavailable."
              : "Downloading your library to this device…";
    return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
            <p className="text-neutral-300">{label}</p>
            <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label="First sync"
                className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-neutral-800"
            >
                <div
                    className="h-full bg-pink-500 transition-[width] duration-200 motion-reduce:transition-none"
                    style={{ width: `${percent}%` }}
                />
            </div>
            <p className="text-sm text-neutral-500">{percent}%</p>
        </main>
    );
}
