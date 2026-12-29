import { useEffect } from "react";
import { useStore } from "@nanostores/react";
import { parsePublicMediaTimestamp } from "@rockit/shared";
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { rockIt } from "@/lib/rockit/rockIt";

function firstParam(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/** Opens `/?media=<id>&t=<seconds>` links once the app shell is ready. */
export function useSharedMediaLink(ready: boolean): void {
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
        if (ready && publicId)
            router.setParams({ media: undefined, t: undefined });
    }, [ready, publicId, timestamp, router]);

    useEffect(() => {
        if (ready && pending)
            void rockIt.sharedMediaLinkManager.openPendingAsync();
    }, [ready, pending]);
}
