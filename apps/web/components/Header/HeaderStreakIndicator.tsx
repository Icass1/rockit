"use client";

import { useEffect, useState, type JSX } from "react";
import { streakCountColor } from "@rockit/ui/headless/streakArtwork";
import { useDesignTheme } from "@rockit/ui/theme";
import { Http } from "@/lib/http";
import StreakFlame from "@/components/Header/StreakFlame";
import { useShellSnapshot } from "@/components/providers/ShellSnapshotProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function StreakIndicator(): JSX.Element | null {
    const theme = useDesignTheme();
    const vocabulary = useVocabulary();
    const snapshot = useShellSnapshot();
    const [streak, setStreak] = useState<number | null>(
        snapshot?.streak ?? null
    );

    useEffect(() => {
        Http.getStreak().then((res) => {
            if (res.isOk()) {
                setStreak(res.result.currentStreak);
            }
        });
    }, []);

    if (!streak || streak <= 0) return null;

    return (
        <div
            className="flex items-center gap-1"
            title={`${streak} ${vocabulary.HOME_STREAK_DAYS}`}
        >
            <span
                className="text-sm font-semibold tabular-nums"
                style={{ color: streakCountColor(streak, theme) }}
            >
                {streak}
            </span>
            <StreakFlame days={streak} />
        </div>
    );
}
