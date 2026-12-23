import { useState, type JSX } from "react";
import {
    getMediaArtistsString,
    getSpotifyChartTitle,
    type SpotifyChartKey,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import {
    FeaturedArtwork,
    MediaArtwork,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Download, Play } from "@rockit/ui/icons";
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";
import { PlaybackArt, toggleCurrent } from "@/components/Media/Playback";

export default function ChartTracks({
    chart,
}: {
    chart: SpotifyChartKey;
}): JSX.Element {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const [attempt, setAttempt] = useState(0);
    const { data, loading, error } = useAsyncResource(async () => {
        const response = await rockIt.queueManager.loadSpotifyChart(
            chart,
            attempt > 0
        );
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    }, chart + attempt);
    const hasPlayable = Boolean(data?.songs.length);
    const playLabel = hasPlayable
        ? data && data.songs.length === data.tracks.length
            ? vocabulary.PLAY
            : vocabulary.HOME_MIX_PLAY_AVAILABLE
        : vocabulary.HOME_CHART_DOWNLOAD_FIRST;
    const PlayIcon = hasPlayable ? Play : Download;

    return (
        <View style={styles.detail}>
            <View style={styles.actions}>
                <FeaturedArtwork
                    kind={chart}
                    size={88}
                    caption={
                        chart === "new-music-spain"
                            ? undefined
                            : vocabulary.HOME_CHART_TOP_50
                    }
                />
                <Text style={styles.heading}>
                    {getSpotifyChartTitle(chart, vocabulary)}
                </Text>
            </View>
            <View style={styles.actions}>
                {data && data.tracks.length > 0 && (
                    <Pressable
                        accessibilityRole="button"
                        style={styles.primaryAction}
                        onPress={() =>
                            void rockIt.queueManager.playSpotifyChartAsync(data)
                        }
                    >
                        <PlayIcon size={16} color={styles.primaryText.color} />
                        <Text style={styles.primaryText}>{playLabel}</Text>
                    </Pressable>
                )}
            </View>
            {loading ? (
                <View style={styles.actions}>
                    <ActivityIndicator color={styles.songTitle.color} />
                    <Text
                        accessibilityLiveRegion="polite"
                        style={styles.secondaryText}
                    >
                        {vocabulary.HOME_CHART_LOADING}
                    </Text>
                </View>
            ) : error || !data?.tracks.length ? (
                <View style={styles.actions}>
                    <Text
                        accessibilityLiveRegion="polite"
                        style={styles.secondaryText}
                    >
                        {vocabulary.HOME_CHART_UNAVAILABLE}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        style={styles.link}
                        onPress={() => setAttempt((value) => value + 1)}
                    >
                        <Text style={styles.songTitle}>{vocabulary.RETRY}</Text>
                    </Pressable>
                </View>
            ) : (
                <FlatList
                    style={{ flex: 1 }}
                    data={data.tracks}
                    keyExtractor={(track) => track.providerUrl}
                    contentContainerStyle={styles.cards}
                    renderItem={({ item, index }) => {
                        const artist = getMediaArtistsString(item);
                        const action = item.downloaded
                            ? vocabulary.PLAY
                            : vocabulary.DOWNLOAD;

                        return (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`${action} · ${item.name} · ${artist}`}
                                onPress={() =>
                                    toggleCurrent(item.publicId) ||
                                    void rockIt.queueManager.playSpotifyChartAsync(
                                        data,
                                        item
                                    )
                                }
                                style={styles.card}
                            >
                                <View>
                                    <PlaybackArt id={item.publicId}>
                                        <MediaArtwork
                                            uri={item.imageUrl}
                                            label={item.name}
                                            size={56}
                                        />
                                    </PlaybackArt>
                                    {chart !== "new-music-spain" && (
                                        <Text style={styles.rank}>
                                            {index + 1}
                                        </Text>
                                    )}
                                    {!item.downloaded && (
                                        <View style={styles.trackAction}>
                                            <Download
                                                size={14}
                                                color={styles.rank.color}
                                            />
                                        </View>
                                    )}
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text
                                        style={styles.songTitle}
                                        numberOfLines={1}
                                    >
                                        {item.name}
                                    </Text>
                                    <Text
                                        style={styles.secondaryText}
                                        numberOfLines={1}
                                    >
                                        {artist}
                                    </Text>
                                </View>
                            </Pressable>
                        );
                    }}
                />
            )}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        detail: {
            flex: 1,
            paddingTop: theme.layout.mobileContentTop,
            paddingHorizontal: theme.spacing.lg,
            gap: 12,
        },
        heading: {
            flex: 1,
            color: theme.colors.foreground,
            fontSize: 23,
            fontWeight: "700",
        },
        actions: {
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
        },
        link: {
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
        },
        secondaryText: { color: theme.legacy.gray400, fontSize: 12 },
        primaryAction: {
            minHeight: 44,
            borderRadius: 22,
            paddingHorizontal: 14,
            gap: 8,
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: theme.legacy.white,
        },
        primaryText: { color: theme.legacy.bg, fontWeight: "600" },
        cards: { gap: 12, paddingBottom: 160 },
        card: { flexDirection: "row", alignItems: "center", gap: 12 },
        songTitle: {
            color: theme.legacy.white,
            fontSize: 14,
            fontWeight: "600",
            marginTop: 6,
        },
        rank: {
            position: "absolute",
            top: 4,
            left: 4,
            borderRadius: 4,
            paddingHorizontal: 5,
            paddingVertical: 2,
            color: theme.legacy.white,
            fontSize: 12,
            fontWeight: "700",
            backgroundColor: withAlpha(theme.colors.backdrop, 0.75),
        },
        trackAction: {
            position: "absolute",
            right: 4,
            bottom: 4,
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: withAlpha(theme.colors.backdrop, 0.75),
        },
    });
