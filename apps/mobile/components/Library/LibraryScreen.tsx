import { useMemo } from "react";
import { useStore } from "@nanostores/react";
import type {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
    FilterMode,
    UpdateLibraryPreferencesRequest,
} from "@rockit/shared";
import { filterBySearch, sortItems } from "@rockit/shared";
import {
    IconButton,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import type { LibraryFoldersControl } from "@rockit/ui/headless/useLibraryFolders";
import { ArrowUpDown, Download, FolderPlus, X } from "@rockit/ui/icons";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { ELibraryActiveType } from "@/models/enums/libraryActiveType";
import { useLibrarySongSearch } from "@/hooks/useLibrarySongSearch";
import { useOfflineLibrarySongs } from "@/hooks/useOfflineLibrarySongs";
import { useContextMenu } from "@/lib/ContextMenuContext";
import { syncManager } from "@/lib/syncManager";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import LibraryContent from "@/components/Library/LibraryContent";
import LibraryFilters from "@/components/Library/LibraryFilters";
import LibraryFolderHeading from "@/components/Library/LibraryFolderHeading";
import {
    LibraryFoldersProvider,
    useLibraryFoldersContext,
} from "@/components/Library/LibraryFoldersContext";
import {
    LibrarySelectionProvider,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import PlayLibraryButton from "@/components/Library/PlayLibraryButton";
import FeaturedCollections from "@/components/Navigation/FeaturedCollections";
import SearchBar from "@/components/Search/SearchBar";

interface LibraryScreenProps {
    loadError?: string;
    addedAtById: ReadonlyMap<string, number>;
    albums: BaseAlbumWithoutSongsResponse[];
    playlists: BasePlaylistWithoutMediasResponse[];
    songs: BaseSongWithAlbumResponse[];
    videos: BaseVideoResponse[];
    stations: BaseStationResponse[];
    shared: BasePlaylistWithoutMediasResponse[];
    searchQuery: string;
    onSearchChange: (query: string) => void;
    activeType: ELibraryActiveType;
    onTypeChange: (type: ELibraryActiveType) => void;
    sortMode: FilterMode;
    view: UpdateLibraryPreferencesRequest["view"];
    onPreferencesChange: (
        change: Partial<UpdateLibraryPreferencesRequest>
    ) => void;
    folders: LibraryFoldersControl;
    /** The folder whose page is open, or null on the library page. */
    folderId: string | null;
}

export default function LibraryScreen(props: LibraryScreenProps) {
    return (
        <LibrarySelectionProvider>
            <LibraryScreenContent {...props} />
        </LibrarySelectionProvider>
    );
}

function LibraryNewFolderButton() {
    const theme = useDesignTheme();
    const { vocabulary } = useVocabulary();
    const library = useLibraryFoldersContext();
    return (
        <IconButton
            label={vocabulary.LIBRARY_NEW_FOLDER}
            onPress={() => library?.createFolder()}
        >
            <FolderPlus size={18} color={theme.colors.foreground} />
        </IconButton>
    );
}

function LibraryScreenContent({
    loadError,
    addedAtById,
    albums,
    playlists,
    songs,
    videos,
    stations,
    shared,
    searchQuery,
    onSearchChange,
    activeType,
    onTypeChange,
    sortMode,
    view,
    onPreferencesChange,
    folders,
    folderId,
}: LibraryScreenProps) {
    const selection = useLibrarySelection()!;
    const online = useStore(syncManager.isOnlineAtom);
    const offline = useOfflineLibrarySongs(
        songs,
        activeType === ELibraryActiveType.Offline
    );
    const theme = useDesignTheme();
    const router = useTypedRouter();
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();

    const filteredAlbums = useMemo(() => {
        const filtered =
            activeType === ELibraryActiveType.All ||
            activeType === ELibraryActiveType.Albums
                ? filterBySearch(albums, searchQuery)
                : [];
        return filtered;
    }, [albums, searchQuery, activeType]);

    const filteredPlaylists = useMemo(() => {
        const filtered =
            activeType === ELibraryActiveType.All ||
            activeType === ELibraryActiveType.Playlists
                ? filterBySearch(playlists, searchQuery)
                : [];
        return filtered;
    }, [playlists, searchQuery, activeType]);

    const searchEnabled =
        activeType === ELibraryActiveType.All ||
        activeType === ELibraryActiveType.Songs;
    // Offline, the request fails fast and the HTTP cache answers queries
    // searched before, which also cover songs only saved in playlists.
    const songSearch = useLibrarySongSearch(
        searchQuery,
        searchEnabled,
        sortMode === "asc"
            ? "name_asc"
            : sortMode === "desc"
              ? "name_desc"
              : "relevance"
    );
    const filteredSongs = useMemo(
        () =>
            activeType === ELibraryActiveType.Offline
                ? filterBySearch(offline.data ?? [], searchQuery)
                : searchEnabled
                  ? searchQuery.trim() &&
                    (online || songSearch.items.length > 0)
                      ? songSearch.items
                      : filterBySearch(songs, searchQuery)
                  : [],
        [
            activeType,
            offline.data,
            online,
            searchEnabled,
            searchQuery,
            songSearch.items,
            songs,
        ]
    );

    const filteredVideos = useMemo(() => {
        const filtered =
            activeType === ELibraryActiveType.All ||
            activeType === ELibraryActiveType.Videos
                ? filterBySearch(videos, searchQuery)
                : [];
        return filtered;
    }, [videos, searchQuery, activeType]);

    const filteredStations = useMemo(
        () =>
            activeType === ELibraryActiveType.All ||
            activeType === ELibraryActiveType.Stations
                ? filterBySearch(stations, searchQuery)
                : [],
        [stations, searchQuery, activeType]
    );
    const filteredShared = useMemo(
        () =>
            activeType === ELibraryActiveType.All ||
            activeType === ELibraryActiveType.Shared
                ? filterBySearch(shared, searchQuery)
                : [],
        [shared, searchQuery, activeType]
    );
    const items = useMemo(() => {
        const all = [
            ...filteredAlbums,
            ...filteredPlaylists,
            ...filteredSongs,
            ...filteredVideos,
            ...filteredStations,
            ...filteredShared,
        ];
        const unique = [
            ...new Map(
                all.map(
                    (media) =>
                        [`${media.type}:${media.publicId}`, media] as const
                )
            ).values(),
        ];
        if (sortMode !== "default") return sortItems(unique, sortMode);
        return unique.sort(
            (a, b) =>
                (addedAtById.get(`${b.type}:${b.publicId}`) ?? 0) -
                    (addedAtById.get(`${a.type}:${a.publicId}`) ?? 0) ||
                a.name.localeCompare(b.name)
        );
    }, [
        filteredAlbums,
        filteredPlaylists,
        filteredSongs,
        filteredVideos,
        filteredStations,
        filteredShared,
        addedAtById,
        sortMode,
    ]);
    const { show, hide } = useContextMenu();
    const { state } = folders;
    const media = useMemo(
        () => [...albums, ...playlists, ...songs, ...videos, ...stations],
        [albums, playlists, songs, videos, stations]
    );
    const hasFolders =
        activeType !== ELibraryActiveType.Offline &&
        activeType !== ELibraryActiveType.Shared;
    const query = searchQuery.trim().toLowerCase();
    // A search looks everywhere. Otherwise only what is directly in the open
    // folder, or at the top level, is listed next to the folders found there.
    const visibleItems = useMemo(
        () =>
            query || !hasFolders || !state
                ? items
                : items.filter(
                      (item) =>
                          (state.locations[item.publicId] ?? null) === folderId
                  ),
        [query, hasFolders, state, items, folderId]
    );
    const visibleFolders = useMemo(() => {
        const found = hasFolders
            ? (state?.folders ?? []).filter((folder) =>
                  query
                      ? folder.name.toLowerCase().includes(query)
                      : folder.parentPublicId === folderId
              )
            : [];
        if (sortMode === "default") return found;
        const direction = sortMode === "asc" ? 1 : -1;
        return found.sort((a, b) => a.name.localeCompare(b.name) * direction);
    }, [hasFolders, state, query, folderId, sortMode]);
    return (
        <LibraryFoldersProvider
            control={folders}
            media={media}
            folderId={folderId}
            onCreated={() => {
                // Bring the new folder into sight.
                onSearchChange("");
                if (!hasFolders) onTypeChange(ELibraryActiveType.All);
            }}
        >
            <View style={{ flex: 1 }}>
                <LibraryContent
                    mosaic={view === "masonry"}
                    folders={visibleFolders}
                    items={visibleItems}
                    extraData={selection.selected}
                    header={
                        <>
                            {folderId && (
                                <LibraryFolderHeading
                                    folders={state?.folders ?? []}
                                    folderId={folderId}
                                />
                            )}
                            <View style={styles.searchRow}>
                                <View style={styles.searchField}>
                                    <SearchBar
                                        value={searchQuery}
                                        onChangeText={onSearchChange}
                                        isSearching={
                                            activeType ===
                                            ELibraryActiveType.Offline
                                                ? offline.loading
                                                : songSearch.loading
                                        }
                                        onClear={() => onSearchChange("")}
                                        placeholder={vocabulary.SEARCH_LIBRARY}
                                    />
                                </View>
                                {!selection.active &&
                                    activeType !==
                                        ELibraryActiveType.Offline && (
                                        <PlayLibraryButton
                                            folderId={folderId ?? undefined}
                                        />
                                    )}
                            </View>
                            {loadError && (
                                <Text
                                    style={{
                                        color: theme.colors["muted-foreground"],
                                    }}
                                >
                                    {vocabulary.ERROR}
                                </Text>
                            )}
                            <View style={styles.controlsRow}>
                                <View style={styles.filtersContainer}>
                                    <LibraryFilters
                                        activeType={activeType}
                                        onTypeChange={onTypeChange}
                                        inFolder={!!folderId}
                                    />
                                </View>
                                <IconButton
                                    label={vocabulary.LIBRARY_SORT}
                                    onPress={() => {
                                        show({
                                            title: vocabulary.LIBRARY_SORT,
                                            options: (
                                                [
                                                    {
                                                        sort: "default",
                                                        label: vocabulary.LIBRARY_SORT,
                                                    },
                                                    {
                                                        sort: "asc",
                                                        label: "A–Z",
                                                    },
                                                    {
                                                        sort: "desc",
                                                        label: "Z–A",
                                                    },
                                                    {
                                                        sort: "recent",
                                                        label: vocabulary.DATE_ADDED,
                                                    },
                                                ] as const
                                            ).map(({ sort, label }) => ({
                                                label,
                                                icon: ArrowUpDown,
                                                onPress: () => {
                                                    hide();
                                                    onPreferencesChange({
                                                        sort,
                                                    });
                                                },
                                            })),
                                        });
                                    }}
                                >
                                    <ArrowUpDown
                                        size={18}
                                        color={theme.colors.foreground}
                                    />
                                </IconButton>
                                <IconButton
                                    label={vocabulary.DOWNLOADS}
                                    onPress={() => router.push("/downloader")}
                                >
                                    <Download
                                        size={theme.typography.subtitle}
                                        color={theme.colors.foreground}
                                    />
                                </IconButton>
                            </View>
                            <View style={styles.controlsRow}>
                                <View style={styles.views}>
                                    {(["masonry", "grid"] as const).map(
                                        (option, index) => (
                                            <Pressable
                                                key={option}
                                                accessibilityRole="button"
                                                accessibilityState={{
                                                    selected: view === option,
                                                }}
                                                onPress={() =>
                                                    onPreferencesChange({
                                                        view: option,
                                                    })
                                                }
                                            >
                                                <Text
                                                    style={{
                                                        color:
                                                            view === option
                                                                ? theme.colors
                                                                      .primary
                                                                : theme.colors
                                                                      .foreground,
                                                    }}
                                                >
                                                    {
                                                        [
                                                            vocabulary.LIBRARY_VIEW_MASONRY,
                                                            vocabulary.LIBRARY_VIEW_GRID,
                                                        ][index]
                                                    }
                                                </Text>
                                            </Pressable>
                                        )
                                    )}
                                </View>
                                <LibraryNewFolderButton />
                            </View>
                            {songSearch.error && (
                                <Pressable
                                    accessibilityRole="button"
                                    onPress={songSearch.retry}
                                >
                                    <Text
                                        style={{
                                            color: theme.colors.destructive,
                                        }}
                                    >
                                        {vocabulary.ERROR} · {vocabulary.RETRY}
                                    </Text>
                                </Pressable>
                            )}
                            {!folderId &&
                                !searchQuery.trim() &&
                                (activeType === ELibraryActiveType.All ||
                                    activeType ===
                                        ELibraryActiveType.Playlists) && (
                                    <>
                                        <FeaturedCollections />
                                    </>
                                )}
                        </>
                    }
                    footer={
                        <>
                            {" "}
                            {songSearch.hasMore && (
                                <Pressable
                                    accessibilityRole="button"
                                    onPress={songSearch.loadMore}
                                    disabled={songSearch.loading}
                                    style={{ padding: theme.spacing.md }}
                                >
                                    <Text
                                        style={{ color: theme.colors.primary }}
                                    >
                                        {vocabulary.SEARCH_LOAD_MORE}
                                    </Text>
                                </Pressable>
                            )}
                        </>
                    }
                />
                {selection.active && (
                    <View
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: theme.spacing.md,
                            backgroundColor: theme.colors.surface,
                            padding: theme.spacing.md,
                        }}
                    >
                        <Text
                            accessibilityRole="text"
                            style={{ flex: 1, color: theme.colors.foreground }}
                        >
                            {selection.selected.length}{" "}
                            {vocabulary.LIBRARY_SELECTED}
                        </Text>
                        <IconButton
                            label={vocabulary.DOWNLOAD_ZIP}
                            disabled={
                                selection.busy || !selection.selected.length
                            }
                            onPress={() => void selection.download()}
                        >
                            {selection.busy ? (
                                <ActivityIndicator
                                    color={theme.colors.primary}
                                />
                            ) : (
                                <Download color={theme.colors.primary} />
                            )}
                        </IconButton>
                        <IconButton
                            label={vocabulary.CANCEL}
                            onPress={selection.cancel}
                        >
                            <X color={theme.colors.foreground} />
                        </IconButton>
                    </View>
                )}
            </View>
        </LibraryFoldersProvider>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        searchRow: { flexDirection: "row", alignItems: "center" },
        searchField: { flex: 1, minWidth: 0 },
        controlsRow: {
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingRight: theme.spacing.sm,
        },
        views: { flexDirection: "row", gap: theme.spacing.lg },
        filtersContainer: {
            flex: 1,
        },
    });
