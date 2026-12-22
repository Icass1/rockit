"use client";

import type { JSX, ReactNode } from "react";
import { DeviceNavigationContext } from "@/components/Device/DeviceNavigation";
import { useSession } from "@/components/providers/SessionProvider";

/** Lets a signed-in user's links open device routes without the server. */
export default function DeviceNavigationProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const signedIn = !!useSession();
    return (
        <DeviceNavigationContext value={signedIn}>
            {children}
        </DeviceNavigationContext>
    );
}
