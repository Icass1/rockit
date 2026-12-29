import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
    isSearchResult,
    type LibraryFolderResponse,
    type TMedia,
} from "@rockit/shared";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import {
    FlatList,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from "react-native";
import { useLandscape } from "@/hooks/useLandscape";
import { useVocabulary } from "@/lib/vocabulary";
import LibraryFolderCard from "@/components/Library/LibraryFolderCard";
import MediaCard from "@/components/Media/MediaCard";

interface LibraryContentProps {
    extraData?: unknown;
    header?: ReactNode;
    footer?: ReactNode;
    /** Listed before the media, as cards of the same size. */
    folders: readonly LibraryFolderResponse[];
    items: TMedia[];
    mosaic?: boolean;
}

type LibraryEntry = LibraryFolderResponse | TMedia;

function entryKey(entry: LibraryEntry): string {
    if (!("type" in entry)) return `folder-${entry.publicId}`;
    return `${entry.type}-${isSearchResult(entry) ? entry.providerUrl : entry.publicId}`;
}

export default function LibraryContent({
    header,
    extraData,
    footer,
    folders,
    items,
    mosaic = false,
}: LibraryContentProps) {
    const landscape = useLandscape();
    const styles = useThemedStyles(createStyles);
    const theme = useDesignTheme();
    const { width } = useWindowDimensions();
    const [measuredWidth, setMeasuredWidth] = useState<number>();
    const columns = Math.max(
        2,
        Math.floor(
            ((measuredWidth ?? width) - theme.spacing.lg * 2) /
                theme.layout.libraryCardMinWidth
        )
    );
    const { vocabulary } = useVocabulary();

    const rows = useMemo(() => {
        const entries = [...folders, ...items];
        const result: LibraryEntry[][] = [];
        for (let index = 0; index < entries.length; index += columns)
            result.push(entries.slice(index, index + columns));
        return result;
    }, [folders, items, columns]);

    const renderItem = useCallback(
        ({ item, index }: { item: LibraryEntry[]; index: number }) => {
            return (
                <View style={styles.gridRow}>
                    {item.map((entry, column) => (
                        <View
                            testID="library-grid-item"
                            key={entryKey(entry)}
                            style={[
                                styles.gridItemWrapper,
                                {
                                    width: `${mosaic && columns === 2 && item.length === 2 ? ((index + column) % 2 === 0 ? 56 : 44) : 100 / columns}%`,
                                },
                            ]}
                        >
                            {"type" in entry ? (
                                <MediaCard media={entry} />
                            ) : (
                                <LibraryFolderCard folder={entry} />
                            )}
                        </View>
                    ))}
                </View>
            );
        },
        [styles, columns, mosaic]
    );

    const keyExtractor = useCallback(
        (item: LibraryEntry[], index: number) =>
            `${entryKey(item[0])}-${index}`,
        []
    );

    return (
        <FlatList
            testID="library-scroll"
            onLayout={({ nativeEvent }) =>
                setMeasuredWidth(nativeEvent.layout.width)
            }
            extraData={extraData}
            data={rows}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            ListHeaderComponent={<>{header}</>}
            ListFooterComponent={<>{footer}</>}
            ListEmptyComponent={
                <Text style={styles.emptyText}>{vocabulary.NO_RESULTS}</Text>
            }
            contentContainerStyle={[
                styles.listContent,
                landscape && { paddingTop: 52 },
            ]}
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={5}
        />
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        listContent: {
            paddingTop: theme.layout.mobileContentTop,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.lg,
        },
        gridItemWrapper: {
            padding: theme.spacing.xs,
        },
        gridRow: {
            flexDirection: "row",
        },
        emptyContainer: {
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
        },
        emptyText: {
            color: theme.legacy.gray400,
            fontSize: theme.typography.label,
        },
    });
