import { useEffect } from "react";
import { keepSharedUrl } from "@/platform/keepSharedUrl";
import { useStore } from "@nanostores/react";
import { parsePublicMediaTimestamp, publicMediaPath } from "@rockit/shared";
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { rockIt } from "@/lib/rockit/rockIt";

function firstParam(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/**
 * Opens `/?media=<id>&t=<seconds>` links once the app shell is ready. Guests
 * have no other page to return to, so their URL is kept and survives a reload.
 */
export function useSharedMediaLink(ready: boolean, guest: boolean): void {
    const router = useRouter();
    const pathname = usePathname();
    const params = useGlobalSearchParams<{ media?: string; t?: string }>();
    const publicId =
        pathname === "/" ? firstParam(params.media) || undefined : undefined;
    const timestamp = parsePublicMediaTimestamp(firstParam(params.t));
    const pending = useStore(rockIt.sharedMediaLinkManager.pendingAtom);

    useEffect(() => {
        if (publicId)
            rockIt.sharedMediaLinkManager.receive({ publicId, timestamp });
    }, [publicId, timestamp]);

    useEffect(() => {
        // Consume the URL so going back home does not replay the link, and
        // opening the same link again does.
        if (ready && !guest && publicId)
            router.setParams({ media: undefined, t: undefined });
    }, [ready, guest, publicId, timestamp, router]);

    useEffect(() => {
        if (!ready || !pending) return;
        if (guest)
            keepSharedUrl(
                publicMediaPath(
                    { type: "song", publicId: pending.publicId },
                    pending.timestamp
                )
            );
        void rockIt.sharedMediaLinkManager.openPendingAsync();
    }, [ready, guest, pending]);
}
