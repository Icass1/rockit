"use client";

import { useEffect, useState, type JSX, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    browserSyncAdapters,
    currentViewer,
    signOut,
    syncUrl,
} from "@/runtime/syncRuntime";
import {
    SyncProvider as SharedSyncProvider,
    useSyncClient,
    useSyncStatus,
} from "@rockit/ui/headless/sync";
import type { RockitSyncViewer } from "@/models/types/syncMutations";
import { StatusBar } from "@/components/StatusBar";

/** Starts the signed-in user's sync client and gates the app on its first copy. */
export function SyncProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const router = useRouter();
    // Read after mount: the server and the first client render show the shell.
    const [viewer, setViewer] = useState<RockitSyncViewer | null>(null);

    useEffect(() => {
        const signedIn = currentViewer();
        if (!signedIn) router.push("/login");
        else setViewer(signedIn);
    }, [router]);

    return (
        <SharedSyncProvider
            url={syncUrl()}
            viewer={viewer}
            adapters={browserSyncAdapters}
            fallback={<Shell />}
        >
            <Gate>{children}</Gate>
        </SharedSyncProvider>
    );
}

function Gate({ children }: { children: ReactNode }): JSX.Element {
    const router = useRouter();
    const client = useSyncClient();
    const status = useSyncStatus();

    useEffect(() => {
        if (status.phase !== "unauthorized") return;
        void signOut(client).then(() => router.push("/login"));
    }, [status.phase, client, router]);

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
                        void signOut(client).then(() => router.push("/login"))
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
