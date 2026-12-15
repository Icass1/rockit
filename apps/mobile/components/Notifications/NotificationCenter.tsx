import { useEffect, useMemo, useRef, useState } from "react";
import {
    BottomSheetFlatList,
    type BottomSheetFlatListMethods,
} from "@gorhom/bottom-sheet";
import { useStore } from "@nanostores/react";
import {
    notificationVocabularyText,
    replaceNotificationGaps,
    type NotificationResponse,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import {
    IconButton,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import {
    Bell,
    Check,
    CheckCheck,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    Download,
    Music2,
    ShieldCheck,
    UserRound,
    X,
} from "@rockit/ui/icons";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePlayerServices } from "@/lib/PlayerContext";
import { useSheet } from "@/lib/SheetContext";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";

const PAGE_SIZE = 20;

function eventIcon(item: NotificationResponse) {
    if (item.vocabularyKey === "NOTIFICATION_ADMIN_REQUEST_CREATED")
        return ShieldCheck;
    if (item.eventKey.endsWith("FAILED")) return CircleAlert;
    if (item.eventKey.startsWith("DOWNLOAD") || item.eventKey === "ZIP_READY")
        return Download;
    if (item.eventKey === "FRIEND_REQUEST" || item.eventKey === "MEDIA_SHARED")
        return UserRound;
    if (item.eventKey.startsWith("IMPORT")) return Music2;
    return Bell;
}

export default function NotificationCenter() {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { bottom } = useSafeAreaInsets();
    const { vocabulary, lang } = useVocabulary();
    const { notificationInbox: manager } = usePlayerServices();
    const items = useStore(manager.notificationsAtom);
    const unreadCount = useStore(manager.unreadCountAtom);
    const total = useStore(manager.totalCountAtom);
    const error = useStore(manager.errorAtom);
    const loading = useStore(manager.loadingAtom);
    const pending = useStore(manager.actionPendingAtom);
    const [unreadOnly, setUnreadOnly] = useState(true);
    const [openingId, setOpeningId] = useState<string>();
    const list = useRef<BottomSheetFlatListMethods>(null);
    const active = useRef(false);
    const sheet = useSheet();
    const router = useTypedRouter();
    const offset = manager.offset;
    const busy = pending || openingId !== undefined;
    const dateFormats = useMemo(
        () => ({
            recent: new Intl.DateTimeFormat(lang, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
            }),
            older: new Intl.DateTimeFormat(lang, {
                year: "numeric",
                month: "short",
                day: "numeric",
            }),
        }),
        [lang]
    );

    useEffect(() => {
        active.current = true;
        manager.setPage(0, true);
        return () => {
            active.current = false;
        };
    }, [manager]);

    function setPage(next: number, only = unreadOnly) {
        setUnreadOnly(only);
        list.current?.scrollToOffset({ offset: 0, animated: false });
        manager.setPage(next, only);
    }

    async function openNotification(item: NotificationResponse) {
        setOpeningId(item.publicId);
        try {
            const url = await manager.destinationAsync(item);
            if (url && active.current) {
                sheet.close();
                router.push(url);
            }
        } finally {
            if (active.current) setOpeningId(undefined);
        }
    }

    const formatDate = (value: string) => {
        const date = new Date(value);
        return (
            date.getFullYear() === new Date().getFullYear()
                ? dateFormats.recent
                : dateFormats.older
        ).format(date);
    };

    return (
        <View
            style={[
                styles.panel,
                { paddingBottom: Math.max(bottom, theme.spacing.sm) },
            ]}
        >
            <View style={styles.header}>
                <View style={styles.heading}>
                    <Text accessibilityRole="header" style={styles.title}>
                        {vocabulary.NOTIFICATIONS_TITLE}
                    </Text>
                    {unreadCount > 0 && (
                        <Text
                            accessibilityLabel={`${unreadCount} ${vocabulary.NOTIFICATIONS_UNREAD}`}
                            style={styles.count}
                        >
                            {unreadCount}
                        </Text>
                    )}
                </View>
                <IconButton
                    label={vocabulary.NOTIFICATIONS_CLOSE}
                    onPress={sheet.close}
                >
                    <X size={20} color={theme.colors["muted-foreground"]} />
                </IconButton>
            </View>
            <View style={styles.toolbar}>
                <View style={styles.filters}>
                    {[true, false].map((only) => (
                        <Pressable
                            key={String(only)}
                            accessibilityRole="button"
                            accessibilityState={{
                                selected: unreadOnly === only,
                            }}
                            onPress={() => setPage(0, only)}
                            style={({ pressed }) => [
                                styles.filter,
                                unreadOnly === only && styles.filterSelected,
                                pressed && styles.pressed,
                            ]}
                        >
                            <Text
                                style={[
                                    styles.filterText,
                                    unreadOnly === only &&
                                        styles.filterTextSelected,
                                ]}
                            >
                                {only
                                    ? vocabulary.NOTIFICATIONS_UNREAD
                                    : vocabulary.NOTIFICATIONS_ALL}
                            </Text>
                        </Pressable>
                    ))}
                </View>
                {unreadCount > 0 && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: busy || loading }}
                        disabled={busy || loading}
                        onPress={() => {
                            void manager.markAllReadAsync().then((success) => {
                                if (success)
                                    list.current?.scrollToOffset({
                                        offset: 0,
                                        animated: false,
                                    });
                            });
                        }}
                        style={({ pressed }) => [
                            styles.markAll,
                            (busy || loading) && styles.disabled,
                            pressed && styles.pressed,
                        ]}
                    >
                        <CheckCheck size={17} color={theme.colors.primary} />
                        <Text style={styles.markAllText}>
                            {vocabulary.NOTIFICATIONS_MARK_ALL}
                        </Text>
                    </Pressable>
                )}
            </View>
            {error && (
                <View accessibilityLiveRegion="polite" style={styles.error}>
                    <Text style={styles.errorText}>
                        {vocabulary.NOTIFICATIONS_LOAD_FAILED}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => void manager.refreshAsync()}
                        style={styles.filter}
                    >
                        <Text style={styles.markAllText}>
                            {vocabulary.RETRY}
                        </Text>
                    </Pressable>
                </View>
            )}
            <BottomSheetFlatList<NotificationResponse>
                ref={list}
                style={styles.list}
                contentContainerStyle={styles.listContent}
                data={items}
                keyExtractor={(item: NotificationResponse) => item.publicId}
                initialNumToRender={10}
                windowSize={5}
                ListEmptyComponent={
                    loading ? (
                        <View
                            style={styles.empty}
                            accessibilityLabel={vocabulary.SEARCH_LOADING}
                        >
                            <ActivityIndicator color={theme.colors.primary} />
                        </View>
                    ) : error ? null : (
                        <View
                            style={styles.empty}
                            accessibilityLiveRegion="polite"
                        >
                            <Bell
                                size={24}
                                color={theme.colors["muted-foreground"]}
                            />
                            <Text style={styles.emptyTitle}>
                                {unreadOnly
                                    ? vocabulary.NOTIFICATIONS_NO_UNREAD
                                    : vocabulary.NOTIFICATIONS_EMPTY}
                            </Text>
                            {!unreadOnly && (
                                <Text style={styles.emptyDetail}>
                                    {vocabulary.NOTIFICATIONS_EMPTY_DETAIL}
                                </Text>
                            )}
                        </View>
                    )
                }
                renderItem={({ item }: { item: NotificationResponse }) => {
                    const unread = !item.readAt;
                    const Icon = eventIcon(item);
                    const message = replaceNotificationGaps(
                        notificationVocabularyText(
                            vocabulary,
                            item.vocabularyKey
                        ),
                        item.replacements
                    );
                    const open = !!item.destination;
                    const body = (
                        <>
                            <View style={styles.tile}>
                                {openingId === item.publicId ? (
                                    <ActivityIndicator
                                        size="small"
                                        color={theme.colors.primary}
                                    />
                                ) : (
                                    <Icon
                                        size={18}
                                        color={
                                            unread
                                                ? theme.colors.primary
                                                : theme.colors[
                                                      "muted-foreground"
                                                  ]
                                        }
                                    />
                                )}
                                {unread && <View style={styles.dot} />}
                            </View>
                            <View style={styles.copy}>
                                <Text
                                    style={[
                                        styles.message,
                                        unread && styles.unreadMessage,
                                    ]}
                                >
                                    {message}
                                </Text>
                                <Text style={styles.date}>
                                    {formatDate(item.dateAdded)}
                                </Text>
                            </View>
                            {open && (
                                <ChevronRight
                                    size={15}
                                    color={theme.colors["muted-foreground"]}
                                />
                            )}
                        </>
                    );
                    return (
                        <View style={styles.row}>
                            {open ? (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`${vocabulary.NOTIFICATIONS_OPEN} · ${message} · ${formatDate(item.dateAdded)}`}
                                    disabled={busy}
                                    onPress={() => void openNotification(item)}
                                    style={({ pressed }) => [
                                        styles.rowBody,
                                        pressed && styles.pressed,
                                    ]}
                                >
                                    {body}
                                </Pressable>
                            ) : (
                                <View style={styles.rowBody}>{body}</View>
                            )}
                            {unread && (
                                <IconButton
                                    label={`${vocabulary.NOTIFICATIONS_MARK_READ} · ${message}`}
                                    disabled={busy || loading}
                                    onPress={() =>
                                        void manager.markRead(item.publicId)
                                    }
                                >
                                    <Check
                                        size={18}
                                        color={theme.colors["muted-foreground"]}
                                    />
                                </IconButton>
                            )}
                        </View>
                    );
                }}
                ListFooterComponent={
                    total > PAGE_SIZE || offset > 0 ? (
                        <View style={styles.pagination}>
                            <IconButton
                                label={vocabulary.NOTIFICATIONS_PREVIOUS}
                                disabled={offset === 0 || busy || loading}
                                onPress={() =>
                                    setPage(Math.max(0, offset - PAGE_SIZE))
                                }
                            >
                                <ChevronLeft
                                    size={18}
                                    color={theme.colors.foreground}
                                />
                            </IconButton>
                            <Text style={styles.date}>
                                {offset + 1}–
                                {Math.min(offset + PAGE_SIZE, total)} / {total}
                            </Text>
                            <IconButton
                                label={vocabulary.NOTIFICATIONS_NEXT}
                                disabled={
                                    offset + PAGE_SIZE >= total ||
                                    busy ||
                                    loading
                                }
                                onPress={() => setPage(offset + PAGE_SIZE)}
                            >
                                <ChevronRight
                                    size={18}
                                    color={theme.colors.foreground}
                                />
                            </IconButton>
                        </View>
                    ) : null
                }
            />
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        panel: { flex: 1 },
        header: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingLeft: theme.spacing.lg,
            paddingRight: theme.spacing.sm,
            gap: theme.spacing.sm,
        },
        heading: {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
        },
        title: {
            flexShrink: 1,
            color: theme.colors["foreground-strong"],
            fontSize: theme.typography.title,
            fontWeight: "700",
        },
        count: {
            color: theme.colors.primary,
            backgroundColor: withAlpha(theme.colors.primary, 0.13),
            borderRadius: theme.radius.full,
            paddingHorizontal: theme.spacing.sm,
            paddingVertical: 3,
            fontSize: theme.typography.caption,
            fontWeight: "700",
            fontVariant: ["tabular-nums"],
            overflow: "hidden",
        },
        toolbar: {
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            columnGap: theme.spacing.sm,
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.xs,
            paddingBottom: theme.spacing.sm,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.colors.border,
        },
        filters: { flexDirection: "row", gap: theme.spacing.xs },
        filter: {
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: theme.spacing.sm,
            borderRadius: theme.radius.md,
        },
        filterSelected: { backgroundColor: theme.colors.hover },
        filterText: {
            color: theme.colors["muted-foreground"],
            fontSize: theme.typography.label,
            fontWeight: "600",
        },
        filterTextSelected: { color: theme.colors["foreground-strong"] },
        markAll: {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.xs,
            minHeight: 44,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.xs,
        },
        markAllText: {
            flexShrink: 1,
            color: theme.colors.primary,
            fontSize: theme.typography.label,
            fontWeight: "600",
        },
        disabled: { opacity: 0.5 },
        pressed: { backgroundColor: theme.colors.hover },
        list: { flex: 1 },
        listContent: { paddingHorizontal: theme.spacing.lg },
        row: {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.xs,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.colors.border,
        },
        rowBody: {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            paddingVertical: theme.spacing.md,
            minHeight: 60,
            borderRadius: theme.radius.md,
        },
        tile: {
            width: 36,
            height: 36,
            alignSelf: "flex-start",
            justifyContent: "center",
            alignItems: "center",
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.hover,
        },
        dot: {
            position: "absolute",
            top: 4,
            right: 4,
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: theme.colors.primary,
        },
        copy: { flex: 1, gap: theme.spacing.xs },
        message: {
            color: theme.colors.foreground,
            fontSize: theme.typography.label,
        },
        unreadMessage: {
            color: theme.colors["foreground-strong"],
            fontWeight: "600",
        },
        date: {
            color: theme.colors["muted-foreground"],
            fontSize: theme.typography.caption,
            fontVariant: ["tabular-nums"],
        },
        empty: {
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: theme.spacing.xxl,
            gap: theme.spacing.sm,
            alignItems: "center",
        },
        emptyTitle: {
            color: theme.colors.foreground,
            fontSize: theme.typography.label,
            fontWeight: "600",
            textAlign: "center",
        },
        emptyDetail: {
            color: theme.colors["muted-foreground"],
            fontSize: theme.typography.label,
            textAlign: "center",
        },
        error: {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            paddingHorizontal: theme.spacing.lg,
        },
        errorText: {
            flex: 1,
            fontSize: theme.typography.label,
            color: theme.colors["destructive-soft"],
        },
        pagination: {
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "center",
            gap: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
        },
    });
