"use client";

import { useEffect } from "react";
import { useCurrentMedia, usePlaybackStore } from "@/hooks/usePlaybackStore";
import { usePlaybackServices } from "@/components/providers/PlaybackProvider";

const DEFAULT_TITLE = "RockIt!";

/** Shows the current media name in the browser tab while it is playing. */
export default function PlaybackTitle(): null {
    const { mediaPlayerManager } = usePlaybackServices();
    const playing = usePlaybackStore(mediaPlayerManager.playingAtom, false);
    const name = useCurrentMedia()?.name;
    // document.title collapses whitespace, so normalize before comparing with it.
    const title = playing ? name?.replace(/\s+/g, " ").trim() : undefined;

    useEffect(() => {
        if (!title) return;

        const applyTitle = (): void => {
            // Leave a missing <title> to Next.js instead of creating a duplicate.
            if (document.querySelector("head > title") === null) return;
            if (document.title !== title) document.title = title;
        };
        applyTitle();

        // Next.js writes the route's own title on navigation; reapply ours.
        const observer = new MutationObserver(applyTitle);
        observer.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
        });

        return (): void => {
            observer.disconnect();
            document.title = DEFAULT_TITLE;
        };
    }, [title]);

    return null;
}
