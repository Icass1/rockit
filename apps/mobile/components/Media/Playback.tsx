import { type ReactNode } from "react";
import {
    getSearchCollectionPath,
    getSearchPlaybackId,
    isList,
    isSearchResult,
    type BaseSearchResultsItem,
    type TMedia,
} from "@rockit/shared";
import { withAlpha } from "@rockit/theme";
import { MediaArtwork, useDesignTheme } from "@rockit/ui";
import { createPlaybackTargets } from "@rockit/ui/headless/usePlaybackTarget";
import { Pause, Play } from "@rockit/ui/icons";
import { Pressable, StyleSheet, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";
import { useLibrarySelection } from "@/components/Library/LibrarySelectionContext";

const { usePlaying, playCollection, toggleCurrent } =
    createPlaybackTargets(rockIt);
export { toggleCurrent };

export function mediaTargets(media: TMedia | BaseSearchResultsItem) {
    const collection = isSearchResult(media)
        ? getSearchCollectionPath(media)?.split("/").pop()
        : isList(media)
          ? media.publicId
          : undefined;
    const id = isSearchResult(media)
        ? getSearchPlaybackId(media)
        : !collection && media.type !== "artist"
          ? media.publicId
          : undefined;
    return { id, collection };
}

// Touch surfaces have no persistent hover. Keep artwork clear until playback.
export function PlaybackArt({
    id,
    chip,
    children,
}: {
    id?: string | null;
    chip?: boolean;
    children: ReactNode;
}) {
    const theme = useDesignTheme();
    const playing = usePlaying(id);
    const selection = useLibrarySelection();
    return (
        <View style={{ position: "relative" }}>
            {children}
            {playing && !selection?.active && (
                <View
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            backgroundColor: withAlpha(
                                theme.colors.backdrop,
                                0.42
                            ),
                            alignItems: "center",
                            justifyContent: "center",
                            borderRadius: theme.radius.md,
                        },
                    ]}
                >
                    <Pause
                        size={chip ? 22 : 42}
                        color={theme.colors["on-media"]}
                        fill={theme.colors["on-media"]}
                    />
                </View>
            )}
        </View>
    );
}

export function CollectionPlay({
    id,
    name,
    chip = false,
    onPlay,
}: {
    id?: string | null;
    name: string;
    chip?: boolean;
    onPlay?: () => void;
}) {
    const theme = useDesignTheme();
    const { vocabulary: v } = useVocabulary();
    const selection = useLibrarySelection();
    const playing = usePlaying(id, true);
    if (selection?.active || (!id && !onPlay)) return null;
    const Icon = playing ? Pause : Play;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${playing ? v.PAUSE : v.PLAY}: ${name}`}
            onPress={(event) => {
                event.stopPropagation();
                if (onPlay) onPlay();
                else if (id) playCollection(id);
            }}
            style={({ pressed }) => [
                chip
                    ? undefined
                    : { position: "absolute", right: 0, bottom: 0 },
                {
                    width: 44,
                    height: 44,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.75 : 1,
                },
            ]}
        >
            <View
                style={{
                    backgroundColor: theme.colors["on-media"],
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: `0 3px 10px ${withAlpha(theme.colors.backdrop, 0.5)}`,
                }}
            >
                <Icon
                    size={19}
                    color={theme.colors["backdrop"]}
                    fill={theme.colors["backdrop"]}
                />
            </View>
        </Pressable>
    );
}

export function ChipArtwork({
    id,
    uri,
    name,
}: {
    id?: string | null;
    uri?: string | null;
    name: string;
}) {
    return (
        <PlaybackArt chip id={id}>
            <MediaArtwork uri={uri} label={name} />
        </PlaybackArt>
    );
}
