"use client";

import { type JSX, type ReactNode } from "react";
import { createPlaybackTargets } from "@rockit/ui/headless/usePlaybackTarget";
import { Download, LoaderCircle, Pause, Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

const { usePlaying, toggleCurrent, playCollection } =
    createPlaybackTargets(rockIt);
export { toggleCurrent };

export function PlaybackGlyph({
    playing = false,
    busy = false,
    download = false,
}: {
    playing?: boolean;
    busy?: boolean;
    download?: boolean;
}): JSX.Element {
    if (busy)
        return (
            <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
        );
    if (download) return <Download aria-hidden />;
    const Icon = playing ? Pause : Play;
    return <Icon aria-hidden fill="currentColor" strokeWidth={1.5} />;
}

export function PlaybackArt({
    children,
    id,
    chip = false,
    video = false,
    playing,
    busy,
    download,
    preview = false,
    disabled = false,
    className = "",
}: {
    children: ReactNode;
    id?: string | null;
    chip?: boolean;
    video?: boolean;
    playing?: boolean;
    busy?: boolean;
    download?: boolean;
    preview?: boolean;
    disabled?: boolean;
    className?: string;
}): JSX.Element {
    const active = usePlaying(
        disabled || playing !== undefined ? undefined : id
    );
    if (disabled) return <>{children}</>;
    return (
        <span
            className={`play-art ${chip ? "play-chip" : video ? "play-video" : ""} ${className}`}
            data-active={playing ?? active}
            data-busy={busy}
            data-download={download}
        >
            {children}
            <span className="play-veil" aria-hidden>
                {preview && (
                    <svg
                        className="preview-ring"
                        viewBox="0 0 64 64"
                        fill="none"
                    >
                        <circle
                            cx="32"
                            cy="32"
                            r="29"
                            stroke="currentColor"
                            strokeOpacity=".32"
                            strokeWidth="3"
                        />
                        <circle
                            cx="32"
                            cy="32"
                            r="29"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            pathLength="100"
                            strokeDasharray="100"
                            strokeDashoffset="var(--preview-offset,100)"
                            transform="rotate(-90 32 32)"
                        />
                    </svg>
                )}
                <PlaybackGlyph
                    playing={playing ?? active}
                    busy={busy}
                    download={download || preview}
                />
            </span>
        </span>
    );
}

// A sibling of the navigation link, never an interactive child of it.
export function CollectionPlay({
    id,
    name,
    chip = false,
    onPlay,
    onActivate,
}: {
    id?: string;
    name: string;
    chip?: boolean;
    onPlay?: () => void;
    onActivate?: () => void;
}): JSX.Element | null {
    const v = useVocabulary();
    const playing = usePlaying(id, true);
    if (!id && !onPlay) return null;
    return (
        <span className={chip ? "play-end" : "play-corner"}>
            <button
                type="button"
                className="play-disc"
                aria-label={`${playing ? v.PAUSE : v.PLAY}: ${name}`}
                aria-pressed={playing}
                onClick={(e) => {
                    e.stopPropagation();
                    onActivate?.();
                    if (onPlay) onPlay();
                    else if (id) playCollection(id);
                }}
            >
                <PlaybackGlyph playing={playing} />
            </button>
        </span>
    );
}
