"use client";

import { createContext, useContext } from "react";
import { useRouter } from "next/navigation";
import { isDeviceHref } from "@/lib/device/deviceRoutes";

/** Whether the page area renders device routes; set by the app layout. */
export const DeviceNavigationContext = createContext(false);

/** Whether ``href`` opens from the device's copy for this user. */
export function useIsDeviceHref(href: unknown): href is string {
    const enabled = useContext(DeviceNavigationContext);
    return enabled && typeof href === "string" && isDeviceHref(href);
}

/**
 * Show a device route. Next.js follows ``history`` changes in
 * ``usePathname`` without a request, and ``DeviceScreens`` renders the path.
 */
export function openDeviceHref(href: string): void {
    const { pathname, search, hash } = window.location;
    if (href !== pathname + search + hash)
        window.history.pushState(null, "", href);
}

/** ``router.push`` that opens device routes without asking the server. */
export function useNavigate(): (href: string) => void {
    const router = useRouter();
    const enabled = useContext(DeviceNavigationContext);
    return (href) => {
        if (enabled && isDeviceHref(href)) openDeviceHref(href);
        else router.push(href);
    };
}
