import { useState, type JSX } from "react";
import {
    getMediaArtistsString,
    getSpotifyChartTitle,
    type SpotifyChartKey,
    type SpotifyChartSummary,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import { MediaArtwork, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import {
    ChartNoAxesColumn,
    Download,
    ExternalLink,
    Play,
} from "@rockit/ui/icons";
import {
    FlatList,
    Linking,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";

function ChartTracks({ chart }: { chart: SpotifyChartSummary }): JSX.Element {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const { data, loading, error, refresh } = useAsyncResource(async () => {
        const response = await Http.getSpotifyChart(chart.key);
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    }, chart.key);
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
                <Pressable
                    accessibilityRole="link"
                    style={styles.link}
                    onPress={() =>
                        void Linking.openURL(chart.sourceUrl).catch(() =>
                            rockIt.notificationManager.notifyError(
                                vocabulary.ERROR
                            )
                        )
                    }
                >
                    <Text style={styles.secondaryText}>
                        {vocabulary.HOME_CHART_OPEN_IN_SPOTIFY}
                    </Text>
                    <ExternalLink
                        size={14}
                        color={styles.secondaryText.color}
                    />
                </Pressable>
            </View>
            {loading ? (
                <Text
                    accessibilityLiveRegion="polite"
                    style={styles.secondaryText}
                >
                    {vocabulary.HOME_CHART_LOADING}
                </Text>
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
                        onPress={() => void refresh()}
                    >
                        <Text style={styles.label}>{vocabulary.RETRY}</Text>
                    </Pressable>
                </View>
            ) : (
                <FlatList
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    data={data.tracks}
                    keyExtractor={(track) => track.providerUrl}
                    contentContainerStyle={styles.cards}
                    renderItem={({ item, index }) => {
                        const artist = getMediaArtistsString(item);
                        const action = item.downloaded
                            ? vocabulary.PLAY
                            : vocabulary.DOWNLOAD;
                        const Icon = item.downloaded ? Play : Download;
                        return (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`${action} · ${item.name} · ${artist}`}
                                onPress={() =>
                                    void rockIt.queueManager.playSpotifyChartAsync(
                                        data,
                                        item
                                    )
                                }
                                style={styles.card}
                            >
                                <View>
                                    <MediaArtwork
                                        uri={item.imageUrl}
                                        label={item.name}
                                        size={108}
                                    />
                                    {chart.key !== "new-music-spain" && (
                                        <Text style={styles.rank}>
                                            {index + 1}
                                        </Text>
                                    )}
                                    <View style={styles.trackAction}>
                                        <Icon
                                            size={14}
                                            color={styles.rank.color}
                                        />
                                    </View>
                                </View>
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
                            </Pressable>
                        );
                    }}
                />
            )}
        </View>
    );
}

export default function HomeSpotifyCharts({
    charts,
}: {
    charts: SpotifyChartSummary[];
}): JSX.Element | null {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const [selected, setSelected] = useState<SpotifyChartKey>();
    const chart = charts.find((entry) => entry.key === selected);
    if (!charts.length) return null;

    return (
        <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>
                {vocabulary.HOME_CHARTS}
            </Text>
            {charts.map((entry) => (
                <Pressable
                    key={entry.key}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: entry.key === selected }}
                    onPress={() =>
                        setSelected(
                            entry.key === selected ? undefined : entry.key
                        )
                    }
                    style={[
                        styles.selector,
                        entry.key === selected && styles.selected,
                    ]}
                >
                    {entry.imageUrl ? (
                        <MediaArtwork uri={entry.imageUrl} label="" size={44} />
                    ) : (
                        <View style={styles.placeholder}>
                            <ChartNoAxesColumn
                                size={18}
                                color={styles.secondaryText.color}
                            />
                        </View>
                    )}
                    <Text style={styles.label}>
                        {getSpotifyChartTitle(entry.key, vocabulary)}
                    </Text>
                </Pressable>
            ))}
            {chart && <ChartTracks key={chart.key} chart={chart} />}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        section: { paddingVertical: 10, gap: 5 },
        title: {
            color: theme.legacy.white,
            fontSize: 20,
            fontWeight: "700",
            marginBottom: 4,
        },
        selector: {
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            padding: 5,
            borderRadius: 8,
        },
        selected: { backgroundColor: withAlpha(theme.legacy.white, 0.1) },
        placeholder: {
            width: 44,
            height: 44,
            borderRadius: 6,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: withAlpha(theme.legacy.white, 0.08),
        },
        label: { color: theme.legacy.white, fontWeight: "600", flexShrink: 1 },
        detail: { gap: 8 },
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
        cards: { gap: 12 },
        card: { width: 108 },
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
