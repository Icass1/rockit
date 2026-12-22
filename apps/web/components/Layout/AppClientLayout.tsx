"use client";

import { Suspense, type JSX } from "react";
import type { QueueResponse, SessionResponse } from "@/dto";
import type { ShellSnapshot } from "@/models/interfaces/shellSnapshot";
import Footer from "@/components/Footer/Footer";
import ShareMediaDialog from "@/components/Friends/ShareMediaDialog";
import Header from "@/components/Header/Header";
import KeyboardHandler from "@/components/KeyboardHandler/KeyboardHandler";
import Navigation from "@/components/Navigation/Navigation";
import PlayerUI from "@/components/PlayerUI/PlayerUI";
import { PlaybackProvider } from "@/components/providers/PlaybackProvider";
import { QueueProvider } from "@/components/providers/QueueProvider";
import { RuntimeProvider } from "@/components/providers/RuntimeProvider";
import { SessionProvider } from "@/components/providers/SessionProvider";
import { ShellSnapshotProvider } from "@/components/providers/ShellSnapshotProvider";
import { WebSyncProvider } from "@/components/providers/WebSyncProvider";
import SharedMediaLink from "@/components/Sharing/SharedMediaLink";

export default function AppClientLayout({
    session,
    queue,
    snapshot,
    children,
}: {
    session?: SessionResponse;
    queue?: QueueResponse;
    /** Set when the service worker keeps this page to open it later. */
    snapshot?: ShellSnapshot;
    children: React.ReactNode;
}): JSX.Element {
    const provisional = snapshot !== undefined;
    return (
        <RuntimeProvider initialSession={session} provisional={provisional}>
            {/* A kept page is complete, so paint it whole: without this the
                browser first paints it half parsed, without header or
                navigation and with the library's columns still moving. */}
            {provisional && (
                <link rel="expect" href="#app-navigation" blocking="render" />
            )}
            <PlaybackProvider>
                <SessionProvider initial={session}>
                    <WebSyncProvider>
                        <QueueProvider
                            initial={{ session, queue, provisional }}
                        >
                            <KeyboardHandler />
                            <Suspense fallback={null}>
                                <SharedMediaLink />
                            </Suspense>

                            {/* Persistent video surface owned by the browser transport */}
                            <div
                                id="rockit-video-root"
                                className="pointer-events-none fixed top-0 left-0 -z-10 h-px w-px overflow-hidden opacity-0"
                                aria-hidden="true"
                            />

                            {/* Main content area */}
                            <div className="bg-background fixed inset-0 left-12">
                                <div
                                    id="main-scroll-container"
                                    className="webkit-scroll h-full w-full overflow-auto pt-28 pb-24"
                                >
                                    {children}
                                </div>
                            </div>

                            {/* Desktop Player UI */}
                            <PlayerUI />

                            {/* Desktop Footer */}
                            <div className="fixed right-0 bottom-0 left-0 z-40 h-24">
                                <Footer />
                            </div>

                            <ShellSnapshotProvider snapshot={snapshot}>
                                {/* Desktop Header */}
                                <div className="fixed top-0 right-0 left-12 z-40 h-24 w-auto">
                                    <Header />
                                </div>

                                {/* Desktop Navigation */}
                                <div
                                    id="app-navigation"
                                    className="fixed top-0 bottom-24 left-0 z-40"
                                >
                                    <Navigation />
                                </div>
                            </ShellSnapshotProvider>

                            <ShareMediaDialog />
                        </QueueProvider>
                    </WebSyncProvider>
                </SessionProvider>
            </PlaybackProvider>
        </RuntimeProvider>
    );
}
