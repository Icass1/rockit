import { getMediaInfoSections, type TMediaWithSearch } from "@rockit/shared";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useMediaInfo } from "@rockit/ui/headless/useMediaInfo";
import { X } from "@rockit/ui/icons";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Http } from "@/lib/http";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";

export default function MediaInfoContent({
    media,
    onClose,
}: {
    media: TMediaWithSearch;
    onClose: () => void;
}) {
    const { vocabulary: v, lang } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const resource = useMediaInfo(
        Http,
        media.publicId,
        (message) => toasterManager.notifyError(message),
        v.MEDIA_INFO_ERROR
    );
    const failed = resource.error || resource.data?.status === "error";
    return (
        <View style={styles.content}>
            <View style={styles.header}>
                <View style={styles.heading}>
                    <Text accessibilityRole="header" style={styles.title}>
                        {v.MEDIA_INFO_TITLE}
                    </Text>
                    <Text style={styles.label}>{media.name}</Text>
                </View>
                <Pressable
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={v.MEDIA_INFO_CLOSE}
                    style={styles.close}
                >
                    <X size={24} color={theme.colors.foreground} />
                </Pressable>
            </View>
            {getMediaInfoSections(media, resource.data, v, lang).map(
                (section) => (
                    <View key={section.title} style={styles.section}>
                        <Text
                            accessibilityRole="header"
                            style={styles.sectionTitle}
                        >
                            {section.title}
                        </Text>
                        {section.rows.map((row) => (
                            <View key={row.label} style={styles.row}>
                                <Text style={[styles.label, styles.cell]}>
                                    {row.label}
                                </Text>
                                <Text
                                    selectable
                                    style={[styles.value, styles.cell]}
                                >
                                    {row.value}
                                </Text>
                            </View>
                        ))}
                    </View>
                )
            )}
            {resource.loading && (
                <View accessibilityLiveRegion="polite" style={styles.loading}>
                    <ActivityIndicator color={theme.colors.primary} />
                    <Text style={styles.label}>{v.MEDIA_INFO_LOADING}</Text>
                </View>
            )}
            {failed ? (
                <View accessibilityLiveRegion="polite" style={styles.section}>
                    <Text style={styles.error}>{v.MEDIA_INFO_ERROR}</Text>
                    <Pressable
                        onPress={() => void resource.refresh()}
                        disabled={resource.loading}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: resource.loading }}
                        style={styles.retry}
                    >
                        <Text style={styles.value}>{v.RETRY}</Text>
                    </Pressable>
                </View>
            ) : (
                !resource.loading &&
                (!resource.data || resource.data.status === "unavailable") && (
                    <Text style={styles.label}>{v.MEDIA_INFO_UNAVAILABLE}</Text>
                )
            )}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        content: {
            padding: theme.spacing.lg,
            paddingBottom: theme.spacing.xl,
            gap: theme.spacing.lg,
        },
        header: {
            flexDirection: "row",
            alignItems: "flex-start",
            gap: theme.spacing.md,
        },
        heading: { flex: 1, gap: theme.spacing.sm },
        title: {
            color: theme.colors.foreground,
            fontSize: 20,
            fontWeight: "700",
        },
        close: { padding: theme.spacing.sm, minWidth: 44, minHeight: 44 },
        section: { gap: theme.spacing.sm },
        sectionTitle: {
            color: theme.colors.foreground,
            fontSize: 16,
            fontWeight: "600",
        },
        row: {
            flexDirection: "row",
            gap: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.legacy.gray800,
        },
        cell: { flex: 1 },
        label: { color: theme.legacy.gray400, fontSize: theme.typography.body },
        value: {
            color: theme.colors.foreground,
            fontSize: theme.typography.body,
            textAlign: "right",
        },
        loading: { gap: theme.spacing.md, alignItems: "center" },
        error: { color: theme.legacy.accent, fontSize: theme.typography.body },
        retry: {
            alignSelf: "flex-start",
            padding: theme.spacing.md,
            borderRadius: theme.radius.md,
            backgroundColor: theme.legacy.bgCardLight,
        },
    });
