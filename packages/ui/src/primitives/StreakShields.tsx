"use client";

import { useState } from "react";
import type { StatsV2SummaryResponse, Vocabulary } from "@rockit/shared";
import { ChevronDown, ChevronUp, Shield, ShieldCheck } from "@rockit/ui/icons";
import { Pressable, Text, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

export function StreakShields({
    summary,
    vocabulary: v,
}: {
    summary: StatsV2SummaryResponse;
    vocabulary: Vocabulary;
}) {
    const theme = useDesignTheme();
    const [expanded, setExpanded] = useState(false);
    const {
        streakShields: count,
        streakShieldGoal: goal,
        streakShieldProgress: progress,
        streakShieldLimit: limit,
    } = summary;
    const Chevron = expanded ? ChevronUp : ChevronDown;
    const muted = theme.colors["muted-foreground"];
    const row = {
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
    } as const;
    return (
        <View style={{ gap: theme.spacing.sm }}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${v.STATS_SHIELDS} ${count}/${limit}`}
                accessibilityState={{ expanded }}
                aria-expanded={expanded}
                onPress={() => setExpanded((open) => !open)}
                style={{
                    ...row,
                    flexWrap: "wrap",
                    minHeight: 44,
                    paddingVertical: theme.spacing.sm,
                }}
            >
                <Text
                    style={{
                        color: theme.colors["foreground-strong"],
                        fontWeight: "600",
                        fontSize: 14,
                    }}
                >
                    {v.STATS_SHIELDS}
                </Text>
                <View style={{ ...row, gap: theme.spacing.xs }}>
                    {Array.from({ length: limit }, (_, index) =>
                        index < count ? (
                            <ShieldCheck
                                key={index}
                                size={17}
                                color={theme.colors.primary}
                            />
                        ) : (
                            <Shield
                                key={index}
                                size={17}
                                color={theme.colors["disabled-foreground"]}
                            />
                        )
                    )}
                </View>
                <Text style={{ color: muted, fontSize: 13 }}>
                    {count}/{limit}
                </Text>
                {count < limit && (
                    <Text style={{ color: muted, fontSize: 13 }}>
                        {v.STATS_SHIELDS_NEXT} · {progress}/{goal}
                    </Text>
                )}
                <Chevron size={16} color={muted} />
            </Pressable>
            {expanded && (
                <Text style={{ fontSize: 13, lineHeight: 19, color: muted }}>
                    {v.STATS_SHIELDS_HINT.replace("{goal}", String(goal))}
                </Text>
            )}
        </View>
    );
}
