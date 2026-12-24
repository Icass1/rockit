import { useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
    getMediaAlbum,
    getMediaArtistsString,
    getMediaSubtitle,
    getQueueItemDuration,
    isDownloadable,
    type QueueMediaItem,
    type TQueueMedia,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import {
    ExplicitBadge,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import {
    Bookmark,
    ExternalLink,
    Menu,
    MoreHorizontal,
    Trash2,
} from "@rockit/ui/icons";
import { Image } from "expo-image";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import { useMediaOffline } from "@/hooks/useMediaOffline";
import type { ContextMenuConfig } from "@/lib/ContextMenuContext";
import { rockIt } from "@/lib/rockit/rockIt";
import { syncManager } from "@/lib/syncManager";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import QueueDragHandle from "@/components/Player/QueueDragHandle";

/** Width of the swipe-to-delete action revealed behind a queue row. */
const DELETE_WIDTH = 80;

interface QueueItemProps {
    item: QueueMediaItem;
    index: number;
    isActive: boolean;
    isDragging?: boolean;
    /** Start a reorder gesture from the dedicated platform handle. */
    drag?: () => void;
    onDragMove?: (dy: number, y: number) => void;
    onDragEnd?: (dy: number | null) => void;
    onDelete: (index: number) => void;
    showMenu: (config: ContextMenuConfig) => void;
    hideMenu: () => void;
    onPlay: (media: TQueueMedia, index: number) => void;
}

export default function QueueItem({
    item,
    index,
    isActive,
    isDragging = false,
    drag,
    onDragMove,
    onDragEnd,
    onDelete,
    showMenu,
    hideMenu,
    onPlay,
}: QueueItemProps) {
    const media = item.media;
    const album = getMediaAlbum(media);
    const router = useTypedRouter();
    const duration = getQueueItemDuration(item);
    const [translation] = useState(() => new Animated.Value(0));
    const { vocabulary } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const swipeableRef = useRef<Swipeable>(null);
    const isSavedOffline = useMediaOffline(media.publicId);
    const isOnline = useStore(syncManager.isOnlineAtom);
    const isNotDownloaded = isOnline
        ? isDownloadable(media) && !media.downloaded
        : !isSavedOffline;

    const openMenu = () => {
        if (isDragging) return;
        showMenu({
            songId: media.type === "song" ? media.publicId : undefined,
            title: media.name,
            subtitle: getMediaSubtitle(media),
            imageUrl: media.imageUrl,
            options: [
                ...(album?.url
                    ? [
                          {
                              label: vocabulary.GO_TO_ALBUM,
                              icon: ExternalLink,
                              onPress: () => {
                                  hideMenu();
                                  // The full player covers the page being opened.
                                  rockIt.playerUIManager.hide();
                                  router.push(album.url);
                              },
                          },
                      ]
                    : []),
                {
                    label: vocabulary.REMOVE_FROM_QUEUE,
                    icon: Trash2,
                    destructive: true,
                    onPress: () => {
                        hideMenu();
                        onDelete(index);
                    },
                },
            ],
        });
    };

    const renderRightActions = (
        _progress: Animated.AnimatedInterpolation<number>,
        // Live row translation: 0 (closed) → -DELETE_WIDTH (fully dragged).
        translation: Animated.AnimatedInterpolation<number>
    ) => {
        // Trash icon starts off-screen to the right and slides into view as
        // the row is dragged left.
        const translateX = translation.interpolate({
            inputRange: [-DELETE_WIDTH, 0],
            outputRange: [0, DELETE_WIDTH],
            extrapolate: "clamp",
        });

        return (
            <View style={styles.deleteAction}>
                <Animated.View style={{ transform: [{ translateX }] }}>
                    <View style={styles.trashIconContainer}>
                        <Trash2
                            size={22}
                            color={theme.colors["foreground-strong"]}
                        />
                    </View>
                </Animated.View>
            </View>
        );
    };

    return (
        <Animated.View
            style={{
                transform: [{ translateY: translation }],
                zIndex: isDragging ? 1 : 0,
            }}
        >
            <Swipeable
                ref={swipeableRef}
                enabled={!isDragging}
                renderRightActions={renderRightActions}
                // Require a deliberate drag past most of the action (or a quick
                // flick — release velocity is factored in) before deleting, so
                // scrolling doesn't accidentally remove items.
                rightThreshold={DELETE_WIDTH * 0.75}
                dragOffsetFromRightEdge={20}
                onSwipeableWillOpen={() => onDelete(index)}
                friction={2}
                overshootRight={false}
            >
                <View
                    style={[
                        styles.container,
                        isActive && styles.containerActive,
                        isDragging && styles.containerDragging,
                        isNotDownloaded && styles.containerNotDownloaded,
                    ]}
                >
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={item.bookmarkName || media.name}
                        accessibilityState={{
                            selected: isActive,
                            busy: isDragging,
                        }}
                        style={styles.media}
                        onLongPress={openMenu}
                        delayLongPress={250}
                        onPress={() => {
                            if (!isDragging) onPlay(media, index);
                        }}
                    >
                        <Image
                            source={{ uri: media.imageUrl }}
                            style={[
                                styles.image,
                                isActive && styles.imageActive,
                                isNotDownloaded && styles.imageNotDownloaded,
                            ]}
                            contentFit="cover"
                            transition={200}
                        />

                        <View style={styles.info}>
                            <View style={styles.titleRow}>
                                {item.bookmarkName !== null &&
                                    item.bookmarkName !== undefined && (
                                        <Bookmark
                                            size={14}
                                            color={theme.colors.primary}
                                        />
                                    )}
                                <Text
                                    style={[
                                        styles.title,
                                        isActive && {
                                            color: theme.legacy.accent,
                                        },
                                        isNotDownloaded &&
                                            styles.titleNotDownloaded,
                                    ]}
                                    numberOfLines={1}
                                >
                                    {item.bookmarkName || media.name}
                                </Text>
                            </View>
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: theme.spacing.xs,
                                }}
                            >
                                <ExplicitBadge
                                    explicit={
                                        media.type === "song"
                                            ? media.explicit
                                            : null
                                    }
                                    label={vocabulary.CONTENT_RATING_EXPLICIT}
                                />
                                <Text
                                    style={[
                                        styles.artist,
                                        isNotDownloaded &&
                                            styles.artistNotDownloaded,
                                    ]}
                                    numberOfLines={1}
                                >
                                    {getMediaArtistsString(media)}
                                </Text>
                            </View>
                        </View>

                        {duration != null && (
                            <Text style={styles.artist}>
                                {Math.floor(duration / 60)}:
                                {Math.floor(duration % 60)
                                    .toString()
                                    .padStart(2, "0")}
                            </Text>
                        )}
                    </Pressable>

                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={vocabulary.MORE_OPTIONS}
                        hitSlop={8}
                        onPress={openMenu}
                        style={styles.more}
                    >
                        <MoreHorizontal
                            size={18}
                            color={theme.colors["muted-foreground"]}
                        />
                    </Pressable>

                    {/* Drag handle — only active when drag prop is provided */}
                    {drag && (
                        <QueueDragHandle
                            label={vocabulary.QUEUE_REORDER_TOUCH}
                            onStart={drag}
                            onMove={(dy, y) => {
                                translation.setValue(dy);
                                onDragMove?.(dy, y);
                            }}
                            onEnd={(dy) => {
                                translation.setValue(0);
                                onDragEnd?.(dy);
                            }}
                        >
                            <Menu
                                size={18}
                                color={withAlpha(
                                    theme.colors["foreground-strong"],
                                    0.35
                                )}
                            />
                        </QueueDragHandle>
                    )}
                </View>
            </Swipeable>
        </Animated.View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        media: {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
        },
        more: {
            minWidth: 32,
            minHeight: 44,
            alignItems: "center",
            justifyContent: "center",
        },
        container: {
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: 10,
            gap: theme.spacing.md,
            backgroundColor: "transparent",
        },
        containerActive: {
            backgroundColor: withAlpha(theme.colors["primary"], 0.08),
        },
        containerDragging: {
            backgroundColor: withAlpha(theme.colors["foreground-strong"], 0.06),
            borderRadius: theme.radius.lg,
            shadowColor: theme.colors["backdrop"],
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
            elevation: 8,
        },
        image: {
            width: 46,
            height: 46,
            borderRadius: 6,
            backgroundColor: theme.legacy.bgCard,
        },
        imageActive: {
            opacity: 0.6,
        },
        containerNotDownloaded: {
            opacity: 0.4,
        },
        imageNotDownloaded: {
            opacity: 0.5,
        },
        titleNotDownloaded: {
            color: theme.legacy.gray600,
        },
        artistNotDownloaded: {
            color: theme.legacy.gray800,
        },
        info: {
            flex: 1,
            minWidth: 0,
        },
        titleRow: {
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            minWidth: 0,
        },
        title: {
            flexShrink: 1,
            fontSize: theme.typography.body,
            fontWeight: "600",
            color: theme.legacy.white,
            marginBottom: 2,
        },
        artist: {
            fontSize: theme.typography.caption,
            color: theme.legacy.gray400,
        },
        dragHandle: {
            width: theme.layout.touchTarget,
            height: theme.layout.touchTarget,
            alignItems: "center",
            justifyContent: "center",
        },
        deleteAction: {
            width: DELETE_WIDTH,
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
        },
        trashIconContainer: {
            width: DELETE_WIDTH,
            height: DELETE_WIDTH,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors["destructive"],
        },
    });
