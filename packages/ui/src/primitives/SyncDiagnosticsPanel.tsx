"use client";

import type { Vocabulary } from "@rockit/shared";
import { useSyncDiagnostics } from "@rockit/ui/headless/sync";
import { Text, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

/**
 * A development panel: connection phase, cursor, pending mutations, the last
 * mutation's round-trip time and the rows held per table. Mount it inside
 * ``SyncProvider`` in development builds only.
 */
export function SyncDiagnosticsPanel({
    vocabulary,
    refreshMs,
}: {
    vocabulary: Vocabulary;
    refreshMs?: number;
}) {
    const theme = useDesignTheme();
    const diagnostics = useSyncDiagnostics(refreshMs);
    const entries: Array<[label: string, value: string]> = [
        [vocabulary.SYNC_DIAGNOSTICS_PHASE, diagnostics.phase],
        [vocabulary.SYNC_DIAGNOSTICS_CURSOR, String(diagnostics.cursor ?? "–")],
        [
            vocabulary.SYNC_DIAGNOSTICS_PENDING,
            String(diagnostics.pendingMutations),
        ],
        [
            vocabulary.SYNC_DIAGNOSTICS_ROUND_TRIP,
            diagnostics.roundTripMs === null
                ? "–"
                : `${Math.round(diagnostics.roundTripMs)} ms`,
        ],
        ...Object.entries(diagnostics.rows).map(
            ([table, count]): [string, string] => [table, String(count)]
        ),
    ];
    return (
        <View
            testID="sync-diagnostics-panel"
            accessibilityLabel={vocabulary.SYNC_DIAGNOSTICS_TITLE}
            style={{
                gap: theme.spacing.xs,
                padding: theme.spacing.md,
                borderRadius: theme.radius.md,
                borderWidth: 1,
                borderColor: theme.colors["border-strong"],
                backgroundColor: theme.colors["surface-raised"],
            }}
        >
            <Text
                accessibilityRole="header"
                style={{
                    color: theme.colors["foreground-strong"],
                    fontSize: theme.typography.label,
                    fontWeight: "600",
                }}
            >
                {vocabulary.SYNC_DIAGNOSTICS_TITLE}
            </Text>
            {entries.map(([label, value]) => (
                <View
                    key={label}
                    style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        gap: theme.spacing.lg,
                    }}
                >
                    <Text
                        style={{
                            color: theme.colors["muted-foreground"],
                            fontSize: theme.typography.label,
                        }}
                    >
                        {label}
                    </Text>
                    <Text
                        style={{
                            color: theme.colors.foreground,
                            fontSize: theme.typography.label,
                            fontVariant: ["tabular-nums"],
                        }}
                    >
                        {value}
                    </Text>
                </View>
            ))}
        </View>
    );
}
