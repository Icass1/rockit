"use client";

import { Suspense, useMemo, type JSX } from "react";
import type { QueueResponse, SessionResponse } from "@/dto";
import { useDeviceBoot } from "@/components/Device/deviceBootContext";
import DeviceNavigationProvider from "@/components/Device/DeviceNavigationProvider";
import DeviceScreens from "@/components/Device/DeviceScreens";
import DeviceStateRecorder from "@/components/Device/DeviceStateRecorder";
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
import { WebSyncProvider } from "@/components/providers/WebSyncProvider";
import SharedMediaLink from "@/components/Sharing/SharedMediaLink";

export default function AppClientLayout({
    session: renderedSession,
    queue: renderedQueue,
    children,
}: {
    session?: SessionResponse;
    queue?: QueueResponse;
    children: React.ReactNode;
}): JSX.Element {
    const boot = useDeviceBoot();
    const session = boot?.session ?? renderedSession;
    const queue = boot ? boot.queue : renderedQueue;
    const provisional = boot !== null;
    const initialPlayback = useMemo(
        () => ({ session, queue, provisional }),
        [session, queue, provisional]
    );
    return (
        <RuntimeProvider initialSession={session} provisional={provisional}>
            <PlaybackProvider>
                <SessionProvider initial={session}>
                    <WebSyncProvider>
                        <QueueProvider initial={initialPlayback}>
                            <DeviceNavigationProvider>
                                <DeviceStateRecorder />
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
                                        <DeviceScreens>
                                            {children}
                                        </DeviceScreens>
                                    </div>
                                </div>

                                {/* Desktop Player UI */}
                                <PlayerUI />

                                {/* Desktop Footer */}
                                <div className="fixed right-0 bottom-0 left-0 z-40 h-24">
                                    <Footer />
                                </div>

                                {/* Desktop Header */}
                                <div className="fixed top-0 right-0 left-12 z-40 h-24 w-auto">
                                    <Header />
                                </div>

                                {/* Desktop Navigation */}
                                <div className="fixed top-0 bottom-24 left-0 z-40">
                                    <Navigation />
                                </div>

                                <ShareMediaDialog />
                            </DeviceNavigationProvider>
                        </QueueProvider>
                    </WebSyncProvider>
                </SessionProvider>
            </PlaybackProvider>
        </RuntimeProvider>
    );
}
