"use client";

import { useEffect, useState, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { afterFirstPaint } from "@/lib/device/firstPaint";
import { rockIt } from "@/lib/rockit/rockIt";
import { useDeviceBoot } from "@/components/Device/deviceBootContext";
import PlayerUIContent from "@/components/PlayerUI/Content";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function PlayerUI(): JSX.Element | null {
    const $isPlayerUIVisible = useStore(rockIt.playerUIManager.visibleAtom);

    const vocabulary = useVocabulary();
    const boot = useDeviceBoot();
    // Off screen at start: in the app shell it waits for the first screen.
    const [mounted, setMounted] = useState(boot === null);
    useEffect(() => {
        if (mounted) return;
        return afterFirstPaint(() => setMounted(true));
    }, [mounted]);

    return (
        <div className="pointer-events-none relative h-full overflow-hidden">
            <div
                role="region"
                aria-label={vocabulary.NOW_PLAYING}
                aria-hidden={!$isPlayerUIVisible}
                inert={!$isPlayerUIVisible}
                className={`bg-backdrop/80 relative flex h-full items-center justify-center overflow-hidden pb-24 pl-12 transition-[translate,visibility] duration-300 motion-reduce:transition-none ${$isPlayerUIVisible ? "pointer-events-auto visible translate-y-0" : "invisible translate-y-full"}`}
            >
                {(mounted || $isPlayerUIVisible) && <PlayerUIContent />}
            </div>
        </div>
    );
}
