import type { ReactNode } from "react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import type { LucideIcon } from "@rockit/ui/icons";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { useVocabulary } from "@/lib/vocabulary";

export function AdminButton({
    label,
    onPress,
    icon: Icon,
    primary,
    selected,
    disabled,
    busy,
}: {
    label: string;
    onPress: () => void;
    icon?: LucideIcon;
    primary?: boolean;
    selected?: boolean;
    disabled?: boolean;
    busy?: boolean;
}) {
    const styles = useAdminStyles();
    const theme = useDesignTheme();
    const color = primary
        ? theme.colors["primary-foreground"]
        : theme.colors.foreground;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: disabled || busy, busy, selected }}
            disabled={disabled || busy}
            onPress={onPress}
            style={({ pressed }) => [
                styles.button,
                primary && styles.primary,
                selected && styles.selected,
                pressed && styles.pressed,
                (disabled || busy) && styles.disabled,
            ]}
        >
            {busy ? (
                <ActivityIndicator size="small" color={color} />
            ) : (
                Icon && <Icon size={16} color={color} />
            )}
            <Text style={[styles.buttonText, { color }]}>{label}</Text>
        </Pressable>
    );
}

export function AdminSection({
    title,
    children,
}: {
    title: string;
    children: ReactNode;
}) {
    const styles = useAdminStyles();
    return (
        <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>
                {title}
            </Text>
            {children}
        </View>
    );
}

export function AdminFeedback({
    loading,
    message,
    retry,
}: {
    loading?: boolean;
    message?: string;
    retry?: () => void;
}) {
    const styles = useAdminStyles();
    const theme = useDesignTheme();
    const { vocabulary: v } = useVocabulary();
    return (
        <View style={styles.feedback} accessibilityLiveRegion="polite">
            {loading ? (
                <ActivityIndicator
                    color={theme.colors.primary}
                    accessibilityLabel={v.SEARCH_LOADING}
                />
            ) : (
                <>
                    <Text style={styles.muted}>{message}</Text>
                    {retry && <AdminButton label={v.RETRY} onPress={retry} />}
                </>
            )}
        </View>
    );
}

export const useAdminStyles = () => useThemedStyles(createStyles);

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        section: { gap: theme.spacing.md },
        heading: {
            color: theme.colors["foreground-strong"],
            fontSize: theme.typography.subtitle,
            fontWeight: "700",
        },
        text: {
            color: theme.colors.foreground,
            fontSize: theme.typography.body,
        },
        strong: {
            color: theme.colors["foreground-strong"],
            fontSize: theme.typography.label,
            fontWeight: "600",
        },
        muted: {
            color: theme.colors["muted-foreground"],
            fontSize: theme.typography.body,
        },
        detail: {
            color: theme.colors["muted-foreground"],
            fontSize: theme.typography.caption,
        },
        accent: { color: theme.colors.primary },
        warning: { color: theme.colors.warning },
        error: { color: theme.colors["destructive-soft"] },
        grow: { flex: 1, minWidth: 0 },
        row: {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
        },
        actions: {
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: theme.spacing.sm,
        },
        card: {
            padding: theme.spacing.md,
            gap: theme.spacing.sm,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.lg,
            borderColor: theme.colors["border-subtle"],
            borderWidth: StyleSheet.hairlineWidth,
        },
        list: { gap: theme.spacing.md },
        input: {
            minHeight: 44,
            color: theme.colors.foreground,
            backgroundColor: theme.colors.secondary,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
            fontSize: theme.typography.label,
        },
        button: {
            minHeight: 44,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
            flexDirection: "row",
            flexShrink: 1,
            alignItems: "center",
            justifyContent: "center",
            gap: theme.spacing.xs,
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.secondary,
        },
        primary: { backgroundColor: theme.colors.primary },
        selected: { backgroundColor: theme.colors.hover },
        pressed: { opacity: 0.75 },
        disabled: { opacity: 0.55 },
        buttonText: {
            flexShrink: 1,
            fontSize: theme.typography.body,
            fontWeight: "600",
        },
        feedback: {
            alignItems: "flex-start",
            paddingVertical: theme.spacing.md,
            gap: theme.spacing.sm,
        },
    });
