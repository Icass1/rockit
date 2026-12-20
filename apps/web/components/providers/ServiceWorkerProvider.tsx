"use client";

import { useEffect, type JSX, type ReactNode } from "react";
import { SerwistProvider, useSerwist } from "@serwist/turbopack/react";

/**
 * Registers the service worker without leaking a rejected registration as a
 * page error. Leaving the page while the browser registers the worker rejects
 * it, and the next visit registers it again.
 */
function ServiceWorkerRegistration(): null {
    const { serwist } = useSerwist();
    useEffect(() => {
        serwist?.register().catch(() => undefined);
    }, [serwist]);
    return null;
}

export function ServiceWorkerProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    return (
        <SerwistProvider swUrl="/serwist/sw.js" register={false}>
            <ServiceWorkerRegistration />
            {children}
        </SerwistProvider>
    );
}
