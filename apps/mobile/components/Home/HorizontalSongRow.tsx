import { memo, useCallback } from "react";
import type {
    BaseSongWithAlbumResponse,
    BaseVideoResponse,
} from "@rockit/shared";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { FlatList, StyleSheet, Text, View } from "react-native";
import SongCard from "@/components/Home/SongCard";

type HorizontalSongRowMedia = BaseSongWithAlbumResponse | BaseVideoResponse;

interface HorizontalSongRowProps {
    title: string;
    songs: HorizontalSongRowMedia[];
    listKey: string;
    onSongPress?: (
        song: HorizontalSongRowMedia,
        allSongs: HorizontalSongRowMedia[]
    ) => void;
}

const ItemSeparator = () => <View style={{ width: 12 }} />;

function HorizontalSongRow({
    title,
    songs,
    listKey,
    onSongPress,
}: HorizontalSongRowProps) {
    const styles = useThemedStyles(createStyles);
    const renderItem = useCallback(
        ({ item }: { item: HorizontalSongRowMedia }) => (
            <SongCard song={item} songs={songs} onPress={onSongPress} />
        ),
        [songs, onSongPress]
    );

    if (songs.length === 0) return null;

    return (
        <View style={styles.container}>
            <Text style={styles.title}>{title}</Text>
            <FlatList
                data={songs}
                horizontal
                keyExtractor={(item) => item.publicId}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.listContent}
                ItemSeparatorComponent={ItemSeparator}
                renderItem={renderItem}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={5}
                removeClippedSubviews={true}
            />
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: { marginBottom: 28 },
        title: {
            fontSize: 20,
            fontWeight: "700",
            color: theme.colors["foreground-strong"],
            paddingHorizontal: 20,
            marginBottom: theme.spacing.md,
        },
        listContent: {
            paddingHorizontal: 20,
        },
    });

export default memo(HorizontalSongRow);
