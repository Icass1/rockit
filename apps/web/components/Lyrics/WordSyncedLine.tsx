"use client";

import type { JSX } from "react";
import type { BaseDynamicLyricsItem } from "@/dto";
import { useLyricWordHighlights } from "@rockit/ui/headless/useLyricWordHighlights";
import type { ReadonlyAtom } from "@/lib/store";
import { HighlightedLyricWord } from "@/components/Lyrics/HighlightedLyricWord";

/** Only the active line subscribes to playback time. */
export function WordSyncedLine({
    line,
    clock,
    active,
    continuous = false,
    nextLineStart,
    offset = 0,
}: {
    line: BaseDynamicLyricsItem;
    clock: ReadonlyAtom<number | null>;
    active: boolean;
    continuous?: boolean;
    nextLineStart?: number | null;
    offset?: number;
}): JSX.Element {
    const words = useLyricWordHighlights(
        clock,
        line,
        active,
        continuous,
        offset,
        nextLineStart
    );
    if (!words) return <>{line.text}</>;
    return (
        <>
            {words.map((word, index) => (
                <HighlightedLyricWord
                    key={index}
                    text={word.text}
                    fill={word.fill}
                />
            ))}
        </>
    );
}
