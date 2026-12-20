import type { ReactNode } from "react";
import { PLACEHOLDER } from "@/constants/assets";
import {
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
} from "@rockit/shared";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { Download } from "@rockit/ui/icons";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";

export default function QuickSelectionsGrid({
    title,
    entries,
    collections,
}: {
    title: string;
    entries: AutoplayRecommendation[];
    collections?: ReactNode;
}) {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    if (!entries.length && !collections) return null;
    return (
        <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>
                {title}
            </Text>
            {collections && <View style={styles.inset}>{collections}</View>}
            <View style={[styles.grid, styles.inset]}>
                {entries.slice(0, 6).map((entry) => {
                    const track = getHomeMixTrack(entry);
                    const artist = getMediaArtistsString(track);
                    const action = track.downloaded
                        ? vocabulary.PLAY
                        : vocabulary.DOWNLOAD;
                    return (
                        <Pressable
                            key={track.publicId ?? `${track.name}:${artist}`}
                            style={styles.item}
                            accessibilityRole="button"
                            accessibilityLabel={`${action} · ${track.name} · ${artist}`}
                            onPress={() =>
                                void rockIt.queueManager.playHomeMixAsync(
                                    entries,
                                    entry
                                )
                            }
                        >
                            <Image
                                source={track.imageUrl || PLACEHOLDER.song}
                                style={styles.thumbnail}
                                accessible={false}
                            />
                            <View style={styles.text}>
                                <Text style={styles.track} numberOfLines={1}>
                                    {track.name}
                                </Text>
                                <Text style={styles.artist} numberOfLines={1}>
                                    {artist}
                                </Text>
                            </View>
                            {!track.downloaded && (
                                <Download
                                    size={12}
                                    color={styles.artist.color}
                                />
                            )}
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        section: {
            paddingHorizontal: theme.spacing.lg,
            marginVertical: 12,
            gap: 12,
        },
        title: { color: theme.legacy.white, fontSize: 20, fontWeight: "700" },
        inset: { marginStart: theme.spacing.sm },
        grid: {
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            rowGap: 6,
        },
        item: {
            width: "48%",
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            minHeight: 48,
        },
        thumbnail: { width: 42, height: 42, borderRadius: theme.radius.sm },
        text: { flex: 1, minWidth: 0 },
        track: { color: theme.legacy.white, fontSize: 13, fontWeight: "600" },
        artist: { color: theme.legacy.gray400, fontSize: 11 },
    });
