"use client";

import type { ComponentProps, JSX } from "react";
import Link from "next/link";
import {
    openDeviceHref,
    useIsDeviceHref,
} from "@/components/Device/DeviceNavigation";

/**
 * ``next/link`` for the whole app: a link to a screen this device can render
 * opens it at once and is not prefetched. Every other link, and opening one in
 * a new tab, works as usual.
 */
export default function AppLink({
    href,
    prefetch,
    onNavigate,
    ...props
}: ComponentProps<typeof Link>): JSX.Element {
    const onDevice = useIsDeviceHref(href);
    return (
        <Link
            {...props}
            href={href}
            prefetch={onDevice ? false : prefetch}
            onNavigate={(event) => {
                onNavigate?.(event);
                if (!onDevice) return;
                event.preventDefault();
                openDeviceHref(href);
            }}
        />
    );
}
