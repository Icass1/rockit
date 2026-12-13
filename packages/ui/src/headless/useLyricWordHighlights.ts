"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { LyricsWord } from "@/dto";
import {
    lyricLineFillEnd,
    lyricPlaybackTime,
    lyricWordFill,
    type ReadonlyAtom,
} from "@rockit/shared";

const EMPTY_WORDS: readonly LyricsWord[] = [];
const serverSnapshot = () => null;
const wordSegmenter =
    typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(undefined, { granularity: "word" })
        : null;

/** Some sources timestamp syllables. Keep those timings for continuous fill. */
function joinLyricWordSegments(
    words: readonly LyricsWord[]
): readonly LyricsWord[] {
    if (words.length < 2) return words;
    const text = words.map((word) => word.text).join("");
    const insideWord = new Set<number>();
    if (wordSegmenter) {
        for (const { index, segment, isWordLike } of wordSegmenter.segment(
            text
        )) {
            if (!isWordLike) continue;
            for (let split = index + 1; split < index + segment.length; split++)
                insideWord.add(split);
        }
    } else {
        // Hermes may lack Intl.Segmenter. Preserve segment boundaries in scripts
        // that don't consistently use spaces between words.
        const lexicalWords =
            /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}]+(?:['’][\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}]+)*/gu;
        for (const match of text.matchAll(lexicalWords)) {
            for (
                let index = match.index + 1;
                index < match.index + match[0].length;
                index++
            )
                insideWord.add(index);
        }
    }

    let position = 0;
    const joined: LyricsWord[] = [];
    for (const word of words) {
        const previous = joined[joined.length - 1];
        if (previous && insideWord.has(position)) {
            joined[joined.length - 1] = {
                text: previous.text + word.text,
                timestamp_s: previous.timestamp_s,
                end_timestamp_s: word.end_timestamp_s,
            };
        } else {
            joined.push(word);
        }
        position += word.text.length;
    }
    return joined;
}

export function useLyricWordHighlights(
    clock: ReadonlyAtom<number | null>,
    line: { words?: LyricsWord[] | null; end_timestamp_s?: number | null },
    active: boolean,
    continuous: boolean,
    offset = 0,
    nextLineStart?: number | null
) {
    const words = useMemo(() => {
        if (!active || !line.words?.length) return EMPTY_WORDS;
        return continuous ? line.words : joinLyricWordSegments(line.words);
    }, [active, continuous, line.words]);
    const subscribe = useCallback(
        (notify: () => void) =>
            words.length ? clock.listen(notify) : () => {},
        [clock, words.length]
    );
    const snapshot = useCallback(() => {
        if (!words.length) return null;
        const time = clock.get();
        if (time === null || !Number.isFinite(time)) return null;
        if (continuous) return time;
        // A step highlight only needs a render when the next word starts.
        const next = words.findIndex(
            (word) => time < lyricPlaybackTime(word.timestamp_s, offset)
        );
        return next < 0 ? words.length : next;
    }, [clock, continuous, offset, words]);
    const position = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
    if (position === null) return null;
    const end = lyricLineFillEnd(line.end_timestamp_s, nextLineStart);
    return words.map((word, index) => ({
        text: word.text,
        fill: continuous
            ? lyricWordFill(
                  word,
                  position,
                  offset,
                  words[index + 1]?.timestamp_s ?? end
              )
            : index < position
              ? ("past" as const)
              : ("future" as const),
    }));
}
