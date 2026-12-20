"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import { BaseLyricsResponse } from "@/dto";
import { useStore } from "@nanostores/react";
import { useLyricHighlightPreference } from "@rockit/ui/browser/useLyricHighlightPreference.web";
import { useActiveLyricIndex } from "@rockit/ui/headless/useActiveLyricIndex";
import { useLyricPlaybackClock } from "@rockit/ui/headless/useLyricPlaybackClock";
import { createPortal } from "react-dom";
import { useLyricAutoScroll } from "@/hooks/useLyricAutoScroll";
import { useLyricsSnapshot } from "@/hooks/useLyricsSnapshot";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { lyricSeekTime } from "@/lib/utils/lyricsTiming";
import { HighlightedLyricWord } from "@/components/Lyrics/HighlightedLyricWord";
import { LyricsMissing } from "@/components/Lyrics/LyricsMissing";
import { WordSyncedLine } from "@/components/Lyrics/WordSyncedLine";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import ProviderTag from "@/components/ProviderTag/ProviderTag";

export default function PlayerUILyrics({
    controlsTarget,
}: {
    controlsTarget?: HTMLElement | null;
}): JSX.Element {
    const [lyricsTab] = useState<"STATIC" | "DYNAMIC">("DYNAMIC");
    const $currentMedia = useStore(rockIt.queueManager.currentMediaAtom);

    return (
        <div className="relative h-full min-h-0 w-full min-w-0">
            {lyricsTab === "STATIC" ? (
                <Lyrics key={$currentMedia?.publicId}></Lyrics>
            ) : (
                <DynamicLyrics
                    key={$currentMedia?.publicId}
                    controlsTarget={controlsTarget}
                />
            )}
        </div>
    );
}

function Lyrics(): JSX.Element {
    const $currentMedia = useStore(rockIt.queueManager.currentMediaAtom);

    const [lyrics, setLyrics] = useState<BaseLyricsResponse>();

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLyrics(undefined);
        if ($currentMedia?.type !== "song") return;
        let cancelled = false;

        Http.getLyricsAsync($currentMedia.publicId).then((response) => {
            if (!cancelled && response.isOk()) {
                setLyrics(response.result);
            }
        });
        return (): void => {
            cancelled = true;
        };
    }, [$currentMedia]);

    return (
        <div className="scrollbar-none overflow-y-auto scroll-smooth pl-7">
            {lyrics?.lines.map((line, index) => (
                <p
                    key={index}
                    className="max-w-full px-4 py-2 text-lg [overflow-wrap:anywhere]"
                >
                    {line}
                </p>
            ))}
        </div>
    );
}

function DynamicLyrics({
    controlsTarget,
}: {
    controlsTarget?: HTMLElement | null;
}): JSX.Element {
    const $currentMedia = useStore(rockIt.queueManager.currentMediaAtom);
    const $vocabulary = useVocabulary();
    const [continuous, setContinuous] = useLyricHighlightPreference();

    const snapshot = useLyricsSnapshot(
        $currentMedia?.type === "song" ? $currentMedia.publicId : undefined
    );
    const lyrics = snapshot.data?.dynamic;
    const loading = snapshot.loading;
    const hasTimedWords =
        lyrics?.lines.some((line) => line.words?.length) ?? false;

    const clock = useLyricPlaybackClock(
        rockIt.mediaPlayerManager,
        hasTimedWords
    );
    const activeIndex = useActiveLyricIndex(
        clock,
        lyrics?.lines,
        lyrics?.offset
    );
    const currentIndex = activeIndex < 0 ? null : activeIndex;

    const containerRef = useRef<HTMLDivElement>(null);

    useLyricAutoScroll(
        containerRef,
        currentIndex === null ? null : `[data-lyric-index="${currentIndex}"]`
    );

    const goToLine = (index: number): void => {
        if (!lyrics) return;
        const timeStamp = lyrics.lines[index].timestamp_s;
        if (timeStamp !== undefined) {
            rockIt.mediaPlayerManager.setCurrentTime(
                lyricSeekTime(timeStamp, lyrics.offset)
            );
        }
    };

    if (loading) {
        return (
            <div className="flex h-full w-full animate-pulse items-center justify-center">
                <p className="text-muted-foreground text-lg">
                    {$vocabulary.LYRICS_LOADING}
                </p>
            </div>
        );
    }

    if (
        !lyrics &&
        !snapshot.data?.lines.length &&
        $currentMedia?.type === "song"
    ) {
        return (
            <div className="h-full overflow-y-auto">
                <LyricsMissing
                    key={$currentMedia.publicId}
                    mediaPublicId={$currentMedia.publicId}
                />
            </div>
        );
    }

    const pendingLabel =
        snapshot.data?.syncStatus === "pending" ? (
            <p
                role="status"
                className="text-primary px-4 py-2 text-center text-xs"
            >
                {$vocabulary.LYRICS_SOURCE_PENDING}
            </p>
        ) : null;
    if (!lyrics) {
        return (
            <div className="scrollbar-none h-full overflow-y-auto pl-7">
                {pendingLabel}
                {snapshot.data?.lines.map((line, index) => (
                    <p
                        key={index}
                        className="max-w-full px-4 py-2 text-lg [overflow-wrap:anywhere]"
                    >
                        {line.text}
                    </p>
                ))}
                {!snapshot.data?.lines.length && (
                    <p>{$vocabulary.LYRICS_UNAVAILABLE}</p>
                )}
            </div>
        );
    }

    const desktopControls = controlsTarget !== undefined;
    const highlightSwitch = (
        <button
            type="button"
            role="switch"
            aria-checked={continuous}
            aria-label={$vocabulary.LYRICS_CONTINUOUS_HIGHLIGHT}
            title={$vocabulary.LYRICS_CONTINUOUS_HIGHLIGHT}
            onClick={() => setContinuous(!continuous)}
            className={`group focus-visible:outline-ring grid place-items-center rounded-lg focus-visible:outline-2 ${desktopControls ? "ignore-click-player-ui size-8" : "size-11"}`}
        >
            <span
                aria-hidden="true"
                className={`grid place-items-center leading-none font-bold ${desktopControls ? "text-foreground-strong group-aria-checked:text-primary text-lg" : "border-border-strong bg-surface-raised group-aria-checked:border-primary group-aria-checked:bg-primary/20 size-[34px] rounded-lg border text-xl"}`}
            >
                <HighlightedLyricWord
                    text="A"
                    fill={continuous ? 0.5 : "past"}
                />
            </span>
        </button>
    );

    return (
        <div className="flex h-full min-h-0 min-w-0 flex-col">
            {hasTimedWords &&
                (desktopControls ? (
                    controlsTarget &&
                    createPortal(highlightSwitch, controlsTarget)
                ) : (
                    <div className="flex shrink-0 justify-end px-4">
                        {highlightSwitch}
                    </div>
                ))}
            <div
                ref={containerRef}
                className="player-lyrics-scroll scrollbar-none relative min-h-0 w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto pb-24 pl-4"
            >
                {pendingLabel}
                {lyrics?.lines.map((line, index) => (
                    <p
                        onClick={() => goToLine(index)}
                        key={index}
                        className={`player-lyric-line cursor-pointer px-4 py-2 font-semibold text-balance ${
                            currentIndex === index
                                ? "player-lyric-line--current text-foreground-strong"
                                : currentIndex !== null && index < currentIndex
                                  ? "text-subtle-foreground hover:text-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                        }`}
                        data-lyric-index={index}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                goToLine(index);
                            }
                        }}
                        id={`dynamic-lyric-line-${index}`}
                    >
                        <WordSyncedLine
                            clock={clock}
                            line={line}
                            active={currentIndex === index}
                            continuous={continuous}
                            nextLineStart={lyrics.lines[index + 1]?.timestamp_s}
                            offset={lyrics.offset}
                        />
                    </p>
                ))}
                <div className="mt-24 flex flex-col items-center gap-4">
                    <div className="flex flex-row items-center gap-4">
                        <label className="text-lg font-semibold">
                            {$vocabulary.LYRICS_BY}
                        </label>
                        {lyrics?.provider && (
                            <ProviderTag
                                className="h-10 w-10"
                                name={lyrics?.provider}
                            />
                        )}
                    </div>
                    <p className="text-muted-foreground text-xs">
                        {lyrics?.publicId}
                    </p>
                </div>
            </div>
        </div>
    );
}
