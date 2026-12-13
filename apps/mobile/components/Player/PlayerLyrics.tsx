import { useEffect, useState } from "react";
import { type LyricsCorrectionContextResponse } from "@/dto";
import { useLyricHighlightPreference } from "@/platform/useLyricHighlightPreference";
import { getMediaArtists } from "@/shared/index";
import { withAlpha } from "@rockit/theme";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useActiveLyricIndex } from "@rockit/ui/headless/useActiveLyricIndex";
import { useLyricPlaybackClock } from "@rockit/ui/headless/useLyricPlaybackClock";
import {
    StyleSheet,
    Switch,
    Text,
    useWindowDimensions,
    View,
} from "react-native";
import { Http } from "@/lib/http";
import { usePlayer } from "@/lib/PlayerContext";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";
import LyricsMissing from "@/components/Player/LyricsMissing";
import PlayerLyricsScroll from "@/components/Player/PlayerLyricsScroll";

export default function PlayerLyrics() {
    const styles = useThemedStyles(createStyles);
    const theme = useDesignTheme();
    const { width, height, fontScale } = useWindowDimensions();
    const { currentMedia, seekTo, isPlayerVisible } = usePlayer();
    const { vocabulary } = useVocabulary();
    const [continuous, setContinuous] = useLyricHighlightPreference();

    const [fetchedLyrics, setLyrics] =
        useState<LyricsCorrectionContextResponse>();
    const [reload, setReload] = useState(0);
    const [loadedPublicId, setLoadedPublicId] = useState<string>();
    const publicId = currentMedia?.publicId;
    const loading = !!publicId && loadedPublicId !== publicId;
    const lyrics =
        publicId && loadedPublicId === publicId ? fetchedLyrics : undefined;
    useEffect(() => {
        if (!publicId) return;
        let cancelled = false;

        void Http.getLyricsCorrectionContextAsync(publicId)
            .then((response) => {
                if (cancelled) return;
                setLyrics(response.isOk() ? response.result : undefined);
                setLoadedPublicId(publicId);
            })
            .catch(() => {
                if (!cancelled) {
                    setLyrics(undefined);
                    setLoadedPublicId(publicId);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [publicId, reload]);

    useEffect(() => {
        if (lyrics?.syncStatus !== "pending") return;
        const timer = setInterval(() => setReload((value) => value + 1), 30000);
        return () => clearInterval(timer);
    }, [lyrics?.syncStatus]);

    const hasTimedWords =
        lyrics?.lines.some((line) => line.words?.length) ?? false;
    const clock = useLyricPlaybackClock(
        rockIt.mediaPlayerManager,
        isPlayerVisible && hasTimedWords
    );
    const activeIndex = useActiveLyricIndex(
        clock,
        lyrics?.lines,
        lyrics?.offset
    );

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <View style={styles.headerRow}>
                    <Text style={styles.headerTitle}>{vocabulary.LYRICS}</Text>
                    {hasTimedWords && (
                        <View style={styles.highlightControl}>
                            <Text
                                style={styles.highlightLabel}
                                accessible={false}
                            >
                                {vocabulary.LYRICS_CONTINUOUS_HIGHLIGHT}
                            </Text>
                            <Switch
                                accessibilityLabel={
                                    vocabulary.LYRICS_CONTINUOUS_HIGHLIGHT
                                }
                                value={continuous}
                                onValueChange={setContinuous}
                                trackColor={{
                                    false: theme.legacy.gray800,
                                    true: theme.legacy.accent,
                                }}
                                thumbColor={theme.legacy.white}
                            />
                        </View>
                    )}
                </View>
                {lyrics?.syncStatus === "pending" && (
                    <Text style={styles.headerSubtitle}>
                        {vocabulary.LYRICS_SOURCE_PENDING}
                    </Text>
                )}
                {currentMedia && (
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                        {currentMedia.name}
                        {" · "}
                        {getMediaArtists(currentMedia)
                            .map((a) => a.name)
                            .join(", ")}
                    </Text>
                )}
            </View>

            {loading && (
                <View style={styles.centerContent}>
                    <Text style={styles.stateText}>
                        {vocabulary.LYRICS_LOADING}
                    </Text>
                </View>
            )}

            {!loading &&
                (!lyrics || lyrics.lines.length === 0) &&
                (currentMedia?.type === "song" ? (
                    <LyricsMissing
                        key={currentMedia.publicId}
                        mediaPublicId={currentMedia.publicId}
                        onSubmitted={() => setReload((value) => value + 1)}
                    />
                ) : (
                    <View style={styles.centerContent}>
                        <Text style={styles.stateText}>
                            {vocabulary.LYRICS_UNAVAILABLE}
                        </Text>
                    </View>
                ))}

            {!loading && lyrics && lyrics.lines.length > 0 && (
                <PlayerLyricsScroll
                    key={`${publicId}:${Math.round(width)}:${Math.round(height)}:${fontScale}`}
                    lyrics={lyrics}
                    currentIndex={activeIndex < 0 ? null : activeIndex}
                    clock={clock}
                    seekTo={seekTo}
                    continuous={continuous}
                />
            )}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: {
            flex: 1,
        },
        header: {
            paddingHorizontal: 20,
            paddingVertical: theme.spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: withAlpha(
                theme.colors["foreground-strong"],
                0.1
            ),
        },
        headerTitle: {
            fontSize: theme.typography.subtitle,
            fontWeight: "700",
            color: theme.legacy.white,
        },
        headerRow: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            columnGap: theme.spacing.sm,
        },
        highlightControl: {
            flexDirection: "row",
            alignItems: "center",
            flexShrink: 1,
            gap: theme.spacing.sm,
        },
        highlightLabel: {
            flexShrink: 1,
            fontSize: theme.typography.label,
            color: theme.legacy.gray400,
        },
        headerSubtitle: {
            fontSize: 13,
            color: theme.legacy.gray400,
            marginTop: 2,
        },
        centerContent: {
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
        },
        stateText: {
            fontSize: theme.typography.label,
            color: theme.legacy.gray400,
            textAlign: "center",
        },
    });
