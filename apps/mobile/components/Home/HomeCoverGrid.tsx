import { PLACEHOLDER } from "@/constants/assets";
import {
    getHomeMixTrack,
    getMediaArtistsString,
    type AutoplayRecommendation,
    type BaseSongWithAlbumResponse,
    type BaseVideoResponse,
} from "@rockit/shared";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { Download } from "@rockit/ui/icons";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";
import MediaPressableWrapper from "@/components/Media/MediaPressableWrapper";
import { PlaybackArt, toggleCurrent } from "@/components/Media/Playback";

type Song = BaseSongWithAlbumResponse | BaseVideoResponse;

export default function HomeCoverGrid({
    title,
    recommendations,
    songs = [],
}: {
    title: string;
    recommendations?: AutoplayRecommendation[];
    songs?: Song[];
}) {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const entries = recommendations ? recommendations.slice(0, 3) : [];
    if (!entries.length && !songs.length) return null;

    return (
        <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>
                {title}
            </Text>
            <View style={styles.row}>
                {recommendations
                    ? entries.map((entry) => {
                          const track = getHomeMixTrack(entry);
                          const artist = getMediaArtistsString(track);
                          const action = track.downloaded
                              ? vocabulary.PLAY
                              : vocabulary.DOWNLOAD;
                          return (
                              <Pressable
                                  key={
                                      track.publicId ??
                                      `${track.name}:${artist}`
                                  }
                                  style={styles.tile}
                                  accessibilityRole="button"
                                  accessibilityLabel={`${action} · ${track.name} · ${artist}`}
                                  onPress={() =>
                                      toggleCurrent(track.publicId) ||
                                      void rockIt.queueManager.playHomeMixAsync(
                                          recommendations,
                                          entry
                                      )
                                  }
                              >
                                  <View>
                                      <PlaybackArt id={track.publicId}>
                                          <Image
                                              source={
                                                  track.imageUrl ||
                                                  PLACEHOLDER.song
                                              }
                                              style={styles.cover}
                                              accessible={false}
                                          />
                                      </PlaybackArt>
                                      {!track.downloaded && (
                                          <View style={styles.badge}>
                                              <Download
                                                  size={13}
                                                  color={styles.name.color}
                                              />
                                          </View>
                                      )}
                                  </View>
                                  <Text style={styles.name} numberOfLines={1}>
                                      {track.name}
                                  </Text>
                              </Pressable>
                          );
                      })
                    : songs.slice(0, 3).map((track) => (
                          <View key={track.publicId} style={styles.tile}>
                              <MediaPressableWrapper
                                  media={track}
                                  allMedia={songs}
                              >
                                  <PlaybackArt id={track.publicId}>
                                      <Image
                                          source={
                                              track.imageUrl || PLACEHOLDER.song
                                          }
                                          style={styles.cover}
                                          accessible={false}
                                      />
                                  </PlaybackArt>
                                  <Text style={styles.name} numberOfLines={1}>
                                      {track.name}
                                  </Text>
                              </MediaPressableWrapper>
                          </View>
                      ))}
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
        row: { flexDirection: "row", gap: 12, marginStart: theme.spacing.sm },
        tile: { flex: 1, maxWidth: "32%", minWidth: 0 },
        cover: {
            width: "100%",
            aspectRatio: 1,
            borderRadius: theme.radius.md,
            backgroundColor: theme.legacy.bgCard,
        },
        name: {
            color: theme.legacy.white,
            fontSize: 13,
            fontWeight: "600",
            marginTop: 7,
        },
        badge: {
            position: "absolute",
            bottom: 4,
            right: 4,
            padding: 5,
            borderRadius: 16,
            backgroundColor: theme.colors.backdrop,
        },
    });
