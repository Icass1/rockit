"use client";

import type { Vocabulary } from "@rockit/shared";
import { syncBootstrapView, useSyncStatus } from "@rockit/ui/headless/sync";
import { Text, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

/**
 * The first-login screen: shown while the device has no copy of the account,
 * with the bootstrap's progress. Renders nothing once the data is here, so an
 * app can mount it over its content inside ``SyncProvider``.
 */
export function SyncBootstrapScreen({
    vocabulary,
    locale,
}: {
    vocabulary: Vocabulary;
    locale: string;
}) {
    const theme = useDesignTheme();
    const view = syncBootstrapView(useSyncStatus(), vocabulary, locale);
    if (!view) return null;
    const percent =
        view.progress === null ? null : Math.round(view.progress * 100);
    return (
        <View
            testID="sync-bootstrap-screen"
            style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                gap: theme.spacing.md,
                padding: theme.spacing.xl,
                backgroundColor: theme.colors.background,
            }}
        >
            <Text
                accessibilityRole="header"
                style={{
                    color: theme.colors["foreground-strong"],
                    fontSize: theme.typography.title,
                    fontWeight: "700",
                    textAlign: "center",
                }}
            >
                {view.title}
            </Text>
            <Text
                style={{
                    maxWidth: theme.layout.contentMax / 2,
                    color: theme.colors["muted-foreground"],
                    fontSize: theme.typography.body,
                    textAlign: "center",
                }}
            >
                {view.description}
            </Text>
            <View
                accessibilityRole="progressbar"
                accessibilityLabel={view.detail}
                accessibilityValue={
                    percent === null
                        ? undefined
                        : { min: 0, max: 100, now: percent }
                }
                style={{
                    width: "100%",
                    maxWidth: theme.layout.contentMax / 3,
                    height: theme.spacing.xs,
                    borderRadius: theme.radius.full,
                    overflow: "hidden",
                    backgroundColor: theme.colors.muted,
                }}
            >
                <View
                    style={{
                        width: `${percent ?? 0}%`,
                        height: "100%",
                        backgroundColor: theme.colors.primary,
                    }}
                />
            </View>
            <Text
                accessibilityLiveRegion="polite"
                style={{
                    color: theme.colors["subtle-foreground"],
                    fontSize: theme.typography.caption,
                    textAlign: "center",
                }}
            >
                {view.detail}
            </Text>
        </View>
    );
}
