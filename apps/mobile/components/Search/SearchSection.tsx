import { useCallback } from "react";
import type { BaseSearchResultsItem, SearchResultGroup } from "@rockit/shared";
import { EEvent, EventManager } from "@rockit/shared";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { Heart, Music, PlusCircle } from "@rockit/ui/icons";
import { FlatList, StyleSheet, View } from "react-native";
import {
    useContextMenu,
    type ContextMenuConfig,
} from "@/lib/ContextMenuContext";
import { Http } from "@/lib/http";
import { useVocabulary } from "@/lib/vocabulary";
import SectionTitle from "@/components/layout/SectionTitle";
import ArtistAvatar from "@/components/Media/ArtistAvatar";
import MediaCard from "@/components/Media/MediaCard";

type ItemLayout = "row" | "grid" | "artist";

interface SearchSectionProps {
    title: string;
    items: SearchResultGroup[];
    layout?: ItemLayout;
}

export default function SearchSection({
    title,
    items,
    layout = "row",
}: SearchSectionProps) {
    const { vocabulary } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const { show, hide } = useContextMenu();

    const buildMainMenu = useCallback(
        (item: BaseSearchResultsItem): ContextMenuConfig => ({
            imageUrl: item.imageUrl,
            title: item.name,
            subtitle: item.artists?.map((a) => a.name).join(", "),
            options: [
                {
                    label: vocabulary.ADD_TO_LIBRARY,
                    icon: Heart,
                    onPress: async () => {
                        hide();
                        const result = await Http.addFromUrlAsync({
                            url: item.providerUrl,
                            addToLibrary: true,
                            addToPlaylist: false,
                            playlistPublicId: null,
                        });
                        if (result.isOk() && result.result?.data) {
                            EventManager.getInstance().dispatchEvent(
                                EEvent.MediaAddedToLibrary,
                                { publicId: result.result.data.publicId }
                            );
                        }
                    },
                },
                {
                    label: vocabulary.ADD_MEDIA_TO_PLAYLIST,
                    icon: PlusCircle,
                    onPress: () => showPlaylistPicker(item),
                },
            ],
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [hide, show, vocabulary]
    );

    const showPlaylistPicker = useCallback(
        async (item: BaseSearchResultsItem) => {
            let playlists: {
                publicId: string;
                name: string;
                imageUrl: string;
            }[] = [];
            try {
                const res = await Http.getUserPlaylistsAsync();
                if (res.isOk() && res.result) {
                    playlists = res.result.playlists;
                }
            } catch {
                // fall through with empty list
            }

            show({
                imageUrl: item.imageUrl,
                title: vocabulary.ADD_MEDIA_TO_PLAYLIST,
                subtitle: item.name,
                backAction: () => show(buildMainMenu(item)),
                options: playlists.map((pl) => ({
                    label: pl.name,
                    icon: Music,
                    onPress: async () => {
                        hide();
                        const result = await Http.addFromUrlAsync({
                            url: item.providerUrl,
                            addToLibrary: false,
                            addToPlaylist: true,
                            playlistPublicId: pl.publicId,
                        });
                        if (result.isOk() && result.result?.data) {
                            const eventManager = EventManager.getInstance();
                            eventManager.dispatchEvent(
                                EEvent.MediaAddedToLibrary,
                                { publicId: result.result.data.publicId }
                            );
                            eventManager.dispatchEvent(
                                EEvent.MediaAddedToPlaylist,
                                {
                                    publicId: result.result.data.publicId,
                                    playlistPublicId: pl.publicId,
                                    position: 0,
                                }
                            );
                        }
                    },
                })),
            });
        },
        [show, hide, buildMainMenu, vocabulary]
    );

    const handlePress = useCallback(
        (item: BaseSearchResultsItem) => {
            show(buildMainMenu(item));
        },
        [show, buildMainMenu]
    );

    const renderGridItem = useCallback(
        ({ item }: { item: SearchResultGroup }) => (
            <View style={styles.gridItem}>
                <MediaCard media={item.media} sources={item.sources} />
            </View>
        ),
        [styles]
    );

    const renderArtistItem = useCallback(
        ({ item }: { item: SearchResultGroup }) => (
            <View style={styles.artistItem}>
                <ArtistAvatar
                    imageUrl={item.media.imageUrl}
                    name={item.media.name}
                    onPress={() => handlePress(item.media)}
                />
            </View>
        ),
        [handlePress, styles]
    );

    const renderItem =
        layout === "grid"
            ? renderGridItem
            : layout === "artist"
              ? renderArtistItem
              : renderGridItem;

    const keyExtractor = useCallback((item: SearchResultGroup) => item.key, []);

    if (items.length === 0) return null;

    return (
        <View style={styles.container}>
            <SectionTitle>{title}</SectionTitle>
            <FlatList
                style={{ flexGrow: 0, flexShrink: 0 }}
                data={items}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                horizontal
                showsHorizontalScrollIndicator={false}
                initialNumToRender={10}
                maxToRenderPerBatch={10}
                removeClippedSubviews={true}
            />
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: {
            marginBottom: theme.spacing.xl,
        },
        gridItem: {
            width: theme.layout.artistArtwork,
            marginRight: theme.spacing.md,
        },
        gridRow: {
            justifyContent: "flex-start",
        },
        artistItem: {
            alignItems: "center",
            width: 100,
            marginHorizontal: theme.spacing.sm,
        },
    });
