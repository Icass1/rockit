import { useState } from "react";
import { PLACEHOLDER } from "@/constants/assets";
import {
    buildHomeMix,
    featuredPlaylistReference,
    getHomeMixTrack,
    getMediaArtistsString,
    getSpotifyChartTitle,
    type AutoplayRecommendation,
    type BaseSongWithAlbumResponse,
    type FeaturedCollectionKey,
    type SongListResponse,
    type SpotifyChartSummary,
} from "@rockit/shared";
import { FeaturedArtwork, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { Download, Play } from "@rockit/ui/icons";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import ChartTracks from "@/components/Home/HomeSpotifyCharts";
import MediaPressableWrapper from "@/components/Media/MediaPressableWrapper";
import {
    CollectionPlay,
    PlaybackArt,
    toggleCurrent,
} from "@/components/Media/Playback";

const mixArtwork = {
    daily: require("@rockit/ui/assets/home-mixes/daily.webp"),
    weekly: require("@rockit/ui/assets/home-mixes/weekly.webp"),
};

function MixTracks({ tracks }: { tracks: AutoplayRecommendation[] }) {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const available = tracks.some((track) => getHomeMixTrack(track).downloaded);
    return (
        <View style={styles.detail}>
            {available && (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                        tracks.every(
                            (entry) => getHomeMixTrack(entry).downloaded
                        )
                            ? vocabulary.PLAY
                            : vocabulary.HOME_MIX_PLAY_AVAILABLE
                    }
                    style={styles.play}
                    onPress={() =>
                        void rockIt.queueManager.playHomeMixAsync(tracks)
                    }
                >
                    <Play size={16} color={styles.playIcon.color} />
                </Pressable>
            )}
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.cards}
            >
                {tracks.map((entry) => {
                    const track = getHomeMixTrack(entry);
                    const artist = getMediaArtistsString(track);
                    const action = track.downloaded
                        ? vocabulary.PLAY
                        : vocabulary.DOWNLOAD;
                    return (
                        <Pressable
                            key={track.publicId ?? `${track.name}:${artist}`}
                            accessibilityRole="button"
                            accessibilityLabel={`${action} · ${track.name} · ${artist}`}
                            onPress={() =>
                                toggleCurrent(track.publicId) ||
                                void rockIt.queueManager.playHomeMixAsync(
                                    tracks,
                                    entry
                                )
                            }
                            style={styles.track}
                        >
                            <View>
                                <PlaybackArt id={track.publicId}>
                                    <Image
                                        source={
                                            track.imageUrl || PLACEHOLDER.song
                                        }
                                        style={styles.trackImage}
                                    />
                                </PlaybackArt>
                                {!track.downloaded && (
                                    <View style={styles.badge}>
                                        <Download
                                            size={14}
                                            color={styles.label.color}
                                        />
                                    </View>
                                )}
                            </View>
                            <Text style={styles.label} numberOfLines={1}>
                                {track.name}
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
    charts,
    featuredLists,
}: {
    familiar: BaseSongWithAlbumResponse[];
    daily?: SongListResponse;
    weekly?: SongListResponse;
    charts: SpotifyChartSummary[];
    featuredLists: FeaturedCollectionKey[];
}) {
    const { vocabulary } = useVocabulary();
    const router = useTypedRouter();
    const styles = useThemedStyles(createStyles);
    const [selected, setSelected] = useState<string>();
    const mixData = { daily, weekly };
    const mixes = (["daily", "weekly"] as const).flatMap((key) => {
        const response = mixData[key];
        if (!response) return [];
        const tracks = buildHomeMix(key, response, familiar);
        return tracks.length
            ? [
                  {
                      key,
                      title:
                          key === "daily"
                              ? vocabulary.HOME_MIX_DAILY
                              : vocabulary.HOME_MIX_WEEKLY,
                      image: mixArtwork[key],
                      tracks,
                  },
              ]
            : [];
    });
    const mixesAndLinks = [
        ...mixes.map((item) => ({ ...item, mark: true })),
        ...charts.map(({ key }) => ({
            key,
            title: getSpotifyChartTitle(key, vocabulary),
            image: undefined,
            mark: false,
        })),
    ];
    const mix = mixes.find((item) => item.key === selected);
    const chart = charts.find((item) => item.key === selected);
    if (!mixesAndLinks.length && !featuredLists.length) return null;
    return (
        <View style={styles.shelf}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.cards}
            >
                {mixesAndLinks.map(({ key, title, image, mark }) => (
                    <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityLabel={title}
                        aria-expanded={key === selected}
                        onPress={() =>
                            setSelected(key === selected ? undefined : key)
                        }
                        style={styles.card}
                    >
                        <View style={styles.cover}>
                            {image === undefined ? (
                                <FeaturedArtwork
                                    kind={key}
                                    size={88}
                                    caption={
                                        key === "spain" || key === "global"
                                            ? vocabulary.HOME_CHART_TOP_50
                                            : undefined
                                    }
                                />
                            ) : (
                                <Image
                                    source={image}
                                    style={StyleSheet.absoluteFill}
                                    accessible={false}
                                />
                            )}
                            {mark && (
                                <Image
                                    source={require("@/assets/images/logo-192.png")}
                                    style={styles.mark}
                                    accessible={false}
                                />
                            )}
                            <CollectionPlay
                                name={title}
                                onPlay={() =>
                                    void rockIt.queueManager.playHomeCollectionAsync(
                                        key,
                                        mixes.find((m) => m.key === key)?.tracks
                                    )
                                }
                            />
                            {key === selected && (
                                <View
                                    pointerEvents="none"
                                    style={styles.selected}
                                />
                            )}
                        </View>
                        <Text style={styles.label} numberOfLines={2}>
                            {title}
                        </Text>
                    </Pressable>
                ))}
                {featuredLists.map((key) => {
                    const playlist = featuredPlaylistReference(key, vocabulary);
                    return (
                        <MediaPressableWrapper
                            key={key}
                            media={playlist}
                            allMedia={[]}
                            renderTrigger={(openMenu) => (
                                <Pressable
                                    accessibilityRole="link"
                                    accessibilityLabel={playlist.name}
                                    accessibilityActions={[
                                        {
                                            name: "showMenu",
                                            label: vocabulary.MORE_OPTIONS,
                                        },
                                    ]}
                                    onAccessibilityAction={(event) => {
                                        if (
                                            event.nativeEvent.actionName ===
                                            "showMenu"
                                        )
                                            openMenu();
                                    }}
                                    onPress={() => router.push(playlist.url)}
                                    onLongPress={openMenu}
                                    style={styles.card}
                                >
                                    <View style={styles.cover}>
                                        <FeaturedArtwork kind={key} size={88} />
                                        <CollectionPlay
                                            id={key}
                                            name={playlist.name}
                                        />
                                    </View>
                                    <Text
                                        style={styles.label}
                                        numberOfLines={2}
                                    >
                                        {playlist.name}
                                    </Text>
                                </Pressable>
                            )}
                        >
                            {null}
                        </MediaPressableWrapper>
                    );
                })}
            </ScrollView>
            {mix && <MixTracks key={mix.key} tracks={mix.tracks} />}
            {chart && <ChartTracks key={chart.key} chart={chart} />}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        shelf: { gap: 12 },
        cards: { gap: 12, paddingBottom: 4 },
        card: { width: 88 },
        cover: {
            width: 88,
            height: 88,
            borderRadius: theme.radius.md,
            overflow: "hidden",
            marginBottom: 7,
        },
        selected: {
            ...StyleSheet.absoluteFill,
            borderRadius: theme.radius.md,
            borderWidth: 2,
            borderColor: theme.colors.primary,
        },
        mark: {
            position: "absolute",
            bottom: 4,
            left: 4,
            width: 20,
            height: 20,
        },
        label: { color: theme.legacy.white, fontSize: 13, fontWeight: "600" },
        detail: { gap: 10 },
        track: { width: 104, gap: 6 },
        trackImage: { width: 104, height: 104, borderRadius: theme.radius.md },
        badge: {
            position: "absolute",
            right: 4,
            bottom: 4,
            padding: 5,
            borderRadius: 16,
            backgroundColor: theme.colors.backdrop,
        },
        play: {
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.legacy.white,
        },
        playIcon: { color: theme.legacy.bg },
    });
