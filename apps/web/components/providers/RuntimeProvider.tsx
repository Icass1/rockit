"use client";

import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    type JSX,
    type ReactNode,
} from "react";
import type { SessionResponse } from "@/dto";
import type { RuntimeServices } from "@/models/interfaces/runtimeServices";
import { afterFirstPaint } from "@/lib/device/firstPaint";
import { rockIt } from "@/lib/rockit/rockIt";
import { ConnectionLifecycle } from "@/lib/runtime/connectionLifecycle";
import { RecommendationArtworkProvider } from "@/components/providers/RecommendationArtworkProvider";

const RuntimeContext = createContext<RuntimeServices | undefined>(undefined);

export function RuntimeProvider({
    children,
    initialSession,
    provisional = false,
    services = rockIt,
}: {
    children: ReactNode;
    initialSession?: SessionResponse;
    /** The page was kept on the device: check the session with the server. */
    provisional?: boolean;
    services?: RuntimeServices;
}): JSX.Element {
    const lifecycle = useMemo(
        () => new ConnectionLifecycle(services),
        [services]
    );
    useEffect(() => {
        if (initialSession)
            services.userManager.seedSession(initialSession, provisional);
    }, [initialSession, provisional, services]);
    useEffect(() => {
        const start = (): void => {
            void lifecycle.start().catch((error: unknown) => {
                console.error("Cannot initialize application runtime", error);
            });
        };
        // The app shell shows the device's state first; connect behind it.
        const cancel = provisional ? afterFirstPaint(start) : undefined;
        if (!provisional) start();
        return () => {
            cancel?.();
            lifecycle.stop();
        };
    }, [lifecycle, provisional]);
    return (
        <RuntimeContext value={services}>
            <RecommendationArtworkProvider>
                {children}
            </RecommendationArtworkProvider>
        </RuntimeContext>
    );
}

export function useRuntimeServices(): RuntimeServices {
    return useContext(RuntimeContext) ?? rockIt;
}
