"use client";

import type { Vocabulary } from "@rockit/shared";
import {
    syncRejectionMessage,
    useSyncRejection,
} from "@rockit/ui/headless/sync";
import { Pressable, Text, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

/**
 * Tells the user that a change the server refused was undone. Mount one per
 * app, inside ``SyncProvider``, over the content: it sits at the bottom of
 * its container and shows the latest rejection until dismissed or timed out.
 */
export function SyncRejectionToast({
    vocabulary,
    bottomInset = 0,
}: {
    vocabulary: Vocabulary;
    /** Space to keep clear below, e.g. a tab bar or the player. */
    bottomInset?: number;
}) {
    const theme = useDesignTheme();
    const { rejection, dismiss } = useSyncRejection();
    if (!rejection) return null;
    const message = syncRejectionMessage(rejection, vocabulary);
    return (
        <View
            pointerEvents="box-none"
            style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: bottomInset + theme.spacing.lg,
                alignItems: "center",
                paddingHorizontal: theme.spacing.lg,
            }}
        >
            <View
                testID="sync-rejection-toast"
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.spacing.md,
                    maxWidth: theme.layout.contentMax,
                    paddingVertical: theme.spacing.sm,
                    paddingLeft: theme.spacing.lg,
                    paddingRight: theme.spacing.sm,
                    borderRadius: theme.radius.md,
                    borderWidth: 1,
                    borderColor: theme.colors["border-strong"],
                    backgroundColor: theme.colors["surface-raised"],
                }}
            >
                <Text
                    style={{
                        flexShrink: 1,
                        color: theme.colors.foreground,
                        fontSize: theme.typography.body,
                    }}
                >
                    {message}
                </Text>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={vocabulary.SYNC_REJECTED_DISMISS}
                    onPress={dismiss}
                    style={({ pressed }) => ({
                        minHeight: theme.layout.touchTarget,
                        justifyContent: "center",
                        paddingHorizontal: theme.spacing.md,
                        borderRadius: theme.radius.sm,
                        opacity: pressed ? 0.7 : 1,
                    })}
                >
                    <Text
                        style={{
                            color: theme.colors.primary,
                            fontSize: theme.typography.label,
                            fontWeight: "600",
                        }}
                    >
                        {vocabulary.SYNC_REJECTED_DISMISS}
                    </Text>
                </Pressable>
            </View>
        </View>
    );
}
