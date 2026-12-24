"use client";

import type { SharedMediasResponse } from "@/dto";
import { useStore } from "@nanostores/react";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import type { SharedMediasState } from "@/models/interfaces/libraryView";
import { Http } from "@/lib/api/browser";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useSession } from "@/components/providers/SessionProvider";

const NONE: SharedMediasResponse["medias"] = [];

/** Media of any type that friends sent to the user, newest first. */
export function useSharedMedias(enabled: boolean): SharedMediasState {
    const session = useSession();
    const { sharingManager } = useRuntimeServices();
    // The inbox follows the server live, so a new or deleted share reloads this.
    const inbox = useStore(sharingManager.inboxAtom);
    const shares = inbox.map((share) => share.publicId).join();
    const { data, loading, error, refresh } = useAsyncResource(
        async () => {
            const response = await Http.getSharedMediasAsync();
            if (!response.isOk()) throw new Error(response.message);
            return response.result.medias;
        },
        `${session?.username}:${shares}`,
        enabled && !!session
    );
    return { medias: data ?? NONE, loading, failed: !!error, refresh };
}
