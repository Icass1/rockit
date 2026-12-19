import {
    buildHomeMix,
    getDiscoverKey,
    getHomeMixTrack,
    getMediaArtistsString,
    type BaseSongWithAlbumResponse,
    type HomeMixPeriod,
    type SongListResponse,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import {
    MediaArtwork,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import { Download, Play } from "@rockit/ui/icons";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";

const mixArtwork = {
    daily: require("@rockit/ui/assets/home-mixes/daily.webp"),
    weekly: require("@rockit/ui/assets/home-mixes/weekly.webp"),
};

function Mix({
    period,
    familiar,
    data,
}: {
    period: HomeMixPeriod;
    familiar: BaseSongWithAlbumResponse[];
    data?: SongListResponse;
}) {
    const { vocabulary } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    if (!data) return null;

    const tracks = buildHomeMix(period, data, familiar);
    if (!tracks.length) return null;

    const title =
        period === "daily"
            ? vocabulary.HOME_MIX_DAILY
            : vocabulary.HOME_MIX_WEEKLY;
    const provider = tracks.some((entry) => entry.kind === "discover")
        ? data.discoverProvider
        : null;
    const available = tracks.some((entry) => getHomeMixTrack(entry).downloaded);
    const playLabel = tracks.every((entry) => getHomeMixTrack(entry).downloaded)
        ? vocabulary.PLAY
        : vocabulary.HOME_MIX_PLAY_AVAILABLE;

    return (
        <View style={styles.section}>
            <View style={styles.header}>
                <View style={styles.cover}>
                    <Image
                        source={mixArtwork[period]}
                        style={StyleSheet.absoluteFill}
                        accessible={false}
                    />
                    <Image
                        source={require("@/assets/images/logo-192.png")}
                        style={styles.mark}
                        accessible={false}
                    />
                </View>
                <View style={styles.titleGroup}>
                    <Text accessibilityRole="header" style={styles.title}>
                        {title}
                    </Text>
                    {provider && (
                        <Text style={styles.artist}>
                            {vocabulary.PLAYER_DISCOVER_TITLE} · {provider}
                        </Text>
                    )}
                </View>
                {available && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${title} · ${playLabel}`}
                        style={styles.play}
                        onPress={() =>
                            void rockIt.queueManager.playHomeMixAsync(tracks)
                        }
                    >
                        <Play
                            size={16}
                            color={theme.legacy.bg}
                            fill={theme.legacy.bg}
                        />
                    </Pressable>
                )}
            </View>
            <ScrollView
                horizontal
                contentContainerStyle={styles.cards}
                showsHorizontalScrollIndicator={false}
            >
                {tracks.map((entry) => {
                    const track = getHomeMixTrack(entry);
                    const artist = getMediaArtistsString(track);
                    const action = track.downloaded
                        ? vocabulary.PLAY
                        : vocabulary.DOWNLOAD;
                    return (
                        <Pressable
                            key={
                                entry.kind === "discover"
                                    ? getDiscoverKey(entry.item)
                                    : entry.song.publicId
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`${action} · ${track.name} · ${artist}`}
                            onPress={() =>
                                void rockIt.queueManager.playHomeMixAsync(
                                    tracks,
                                    entry
                                )
                            }
                            style={styles.card}
                        >
                            <View>
                                <MediaArtwork
                                    uri={track.imageUrl}
                                    label={track.name}
                                    size={108}
                                />
                                {!track.downloaded && (
                                    <View style={styles.download}>
                                        <Download
                                            size={14}
                                            color={theme.legacy.white}
                                        />
                                    </View>
                                )}
                            </View>
                            <Text style={styles.track} numberOfLines={1}>
                                {track.name}
                            </Text>
                            <Text style={styles.artist} numberOfLines={1}>
                                {artist}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
        </View>
    );
}

export default function HomeMixes({
    familiar,
    daily,
    weekly,
}: {
    familiar: BaseSongWithAlbumResponse[];
    daily?: SongListResponse;
    weekly?: SongListResponse;
}) {
    return (
        <>
            <Mix period="daily" familiar={familiar} data={daily} />
            <Mix period="weekly" familiar={familiar} data={weekly} />
        </>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        section: { paddingVertical: 10 },
        header: {
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            marginBottom: 10,
        },
        cover: { width: 80, height: 80, borderRadius: 8, overflow: "hidden" },
        mark: {
            position: "absolute",
            bottom: 4,
            left: 4,
            width: 20,
            height: 20,
        },
        titleGroup: { flex: 1 },
        title: { color: theme.legacy.white, fontSize: 20, fontWeight: "700" },
        cards: { gap: 12 },
        card: { width: 108 },
        track: {
            color: theme.legacy.white,
            fontSize: 14,
            fontWeight: "600",
            marginTop: 6,
        },
        artist: { color: theme.legacy.gray400, fontSize: 12 },
        play: {
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.legacy.white,
        },
        download: {
            position: "absolute",
            bottom: 4,
            right: 4,
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: withAlpha(theme.colors.backdrop, 0.75),
        },
    });
