import { useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import type {
    BaseAlbumWithoutSongsResponse,
    BasePlaylistWithoutMediasResponse,
    BaseSongWithAlbumResponse,
    BaseStationResponse,
    BaseVideoResponse,
    FilterMode,
} from "@rockit/shared";
import { filterBySearch, sortItems } from "@rockit/shared";
import {
    IconButton,
    LibraryFolderArtwork,
    libraryFolderColors,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import { libraryFolderCovers } from "@rockit/ui/headless/libraryFolderCovers";
import type { LibraryOrganizationControl } from "@rockit/ui/headless/useLibraryOrganization";
import {
    ArrowUpDown,
    Download,
    Folder,
    FolderInput,
    FolderPlus,
    X,
} from "@rockit/ui/icons";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { ELibraryActiveType } from "@/models/enums/libraryActiveType";
import { useLibrarySongSearch } from "@/hooks/useLibrarySongSearch";
import { useOfflineLibrarySongs } from "@/hooks/useOfflineLibrarySongs";
import { useContextMenu } from "@/lib/ContextMenuContext";
import { rockIt } from "@/lib/rockit/rockIt";
import { syncManager } from "@/lib/syncManager";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import LibraryContent from "@/components/Library/LibraryContent";
import LibraryFilters from "@/components/Library/LibraryFilters";
import {
    LibrarySelectionProvider,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import PlayLibraryButton from "@/components/Library/PlayLibraryButton";
import MediaCard from "@/components/Media/MediaCard";
import { CollectionPlay } from "@/components/Media/Playback";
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
    organization: LibraryOrganizationControl;
}

export default function LibraryScreen(props: LibraryScreenProps) {
    return (
        <LibrarySelectionProvider>
            <LibraryScreenContent {...props} />
        </LibrarySelectionProvider>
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
    organization,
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
    const { state, save, saving } = organization;
    const [opened, setOpened] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [creating, setCreating] = useState(false);
    const { show, hide } = useContextMenu();
    const activeFolder = state?.folders.find((folder) => folder.id === opened);
    const folderId = activeFolder?.id ?? null;
    const previews = useMemo(
        () =>
            libraryFolderCovers(
                [...albums, ...playlists, ...songs, ...videos, ...stations],
                state?.locations ?? {}
            ),
        [albums, playlists, songs, videos, stations, state?.locations]
    );
    const foldersMode =
        state?.view === "folders" &&
        activeType !== ELibraryActiveType.Offline &&
        activeType !== ELibraryActiveType.Shared;
    const path = (id: string | null): string => {
        const labels: string[] = [];
        let current = state?.folders.find((folder) => folder.id === id);
        while (current) {
            labels.unshift(current.name);
            const parent = current.parentId;
            current = state?.folders.find((folder) => folder.id === parent);
        }
        return labels.join(" / ") || vocabulary.LIBRARY;
    };
    return (
        <View style={{ flex: 1 }}>
            <LibraryContent
                mosaic={state?.view === "masonry"}
                items={
                    foldersMode
                        ? items.filter(
                              (item) =>
                                  (state?.locations[item.publicId] ?? null) ===
                                  folderId
                          )
                        : items
                }
                renderMedia={
                    foldersMode && state
                        ? (item) => (
                              <View>
                                  <MediaCard media={item} />
                                  <IconButton
                                      label={vocabulary.LIBRARY_MOVE_TO_FOLDER}
                                      disabled={saving}
                                      onPress={() => {
                                          show({
                                              title: item.name,
                                              options: [
                                                  null,
                                                  ...state.folders.map(
                                                      (folder) => folder.id
                                                  ),
                                              ].map((destination) => ({
                                                  label: path(destination),
                                                  icon: Folder,
                                                  onPress: () => {
                                                      hide();
                                                      const locations = {
                                                          ...state.locations,
                                                      };
                                                      if (destination)
                                                          locations[
                                                              item.publicId
                                                          ] = destination;
                                                      else
                                                          delete locations[
                                                              item.publicId
                                                          ];
                                                      void save({ locations });
                                                  },
                                              })),
                                          });
                                      }}
                                  >
                                      <FolderInput
                                          color={theme.colors.foreground}
                                          size={18}
                                      />
                                  </IconButton>
                              </View>
                          )
                        : state?.view === "grid"
                          ? (item) => <MediaCard media={item} />
                          : undefined
                }
                extraData={selection.selected}
                header={
                    <>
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
                                activeType !== ELibraryActiveType.Offline && (
                                    <PlayLibraryButton />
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
                                />
                            </View>
                            {state && (
                                <IconButton
                                    label={vocabulary.LIBRARY_SORT}
                                    disabled={saving}
                                    onPress={() => {
                                        show({
                                            title: vocabulary.LIBRARY_SORT,
                                            options: [
                                                {
                                                    sort: "default",
                                                    label: vocabulary.LIBRARY_SORT,
                                                },
                                                { sort: "asc", label: "A–Z" },
                                                { sort: "desc", label: "Z–A" },
                                                {
                                                    sort: "recent",
                                                    label: vocabulary.DATE_ADDED,
                                                },
                                            ].map(({ sort, label }) => ({
                                                label,
                                                icon: ArrowUpDown,
                                                onPress: () => {
                                                    hide();
                                                    void save({
                                                        sort: sort as typeof state.sort,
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
                            )}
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
                        {state && (
                            <View style={styles.controlsRow}>
                                {(["masonry", "grid", "folders"] as const).map(
                                    (view, index) => (
                                        <Pressable
                                            key={view}
                                            accessibilityRole="button"
                                            accessibilityState={{
                                                selected: state.view === view,
                                            }}
                                            disabled={saving}
                                            onPress={() => void save({ view })}
                                        >
                                            <Text
                                                style={{
                                                    color:
                                                        state.view === view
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
                                                        vocabulary.LIBRARY_VIEW_FOLDERS,
                                                    ][index]
                                                }
                                            </Text>
                                        </Pressable>
                                    )
                                )}
                            </View>
                        )}
                        {foldersMode && state && (
                            <>
                                <View style={styles.controlsRow}>
                                    <Pressable
                                        onPress={() =>
                                            setOpened(
                                                activeFolder?.parentId ?? null
                                            )
                                        }
                                    >
                                        <Text
                                            style={{
                                                color: theme.colors.foreground,
                                            }}
                                        >
                                            {path(folderId)}
                                        </Text>
                                    </Pressable>
                                    <IconButton
                                        label={vocabulary.LIBRARY_NEW_FOLDER}
                                        disabled={saving}
                                        onPress={() => setCreating(true)}
                                    >
                                        <FolderPlus
                                            color={theme.colors.foreground}
                                            size={20}
                                        />
                                    </IconButton>
                                </View>
                                {creating && (
                                    <View style={styles.controlsRow}>
                                        <TextInput
                                            value={name}
                                            onChangeText={setName}
                                            placeholder={
                                                vocabulary.LIBRARY_FOLDER_NAME
                                            }
                                            placeholderTextColor={
                                                theme.colors["muted-foreground"]
                                            }
                                            maxLength={80}
                                            style={{
                                                color: theme.colors.foreground,
                                                flex: 1,
                                            }}
                                        />
                                        <Pressable
                                            disabled={saving || !name.trim()}
                                            onPress={() => {
                                                void save({
                                                    folders: [
                                                        ...state.folders,
                                                        {
                                                            id: `folder-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                                                            name: name.trim(),
                                                            parentId: folderId,
                                                            color: null,
                                                        },
                                                    ],
                                                });
                                                setName("");
                                                setCreating(false);
                                            }}
                                        >
                                            <Text
                                                style={{
                                                    color: theme.colors.primary,
                                                }}
                                            >
                                                {
                                                    vocabulary.LIBRARY_CREATE_FOLDER
                                                }
                                            </Text>
                                        </Pressable>
                                    </View>
                                )}
                                {activeFolder && (
                                    <View
                                        accessibilityLabel={
                                            vocabulary.LIBRARY_FOLDER_COLOR
                                        }
                                        style={{
                                            flexDirection: "row",
                                            flexWrap: "wrap",
                                            marginBottom: 8,
                                        }}
                                    >
                                        {libraryFolderColors.map(
                                            (color, index) => {
                                                const selected =
                                                    (activeFolder.color ??
                                                        libraryFolderColors[0]) ===
                                                    color;
                                                return (
                                                    <Pressable
                                                        key={color}
                                                        accessibilityRole="button"
                                                        accessibilityState={{
                                                            selected,
                                                            disabled: saving,
                                                        }}
                                                        accessibilityLabel={`${vocabulary.LIBRARY_FOLDER_COLOR} ${index + 1}`}
                                                        disabled={saving}
                                                        style={{
                                                            width: 44,
                                                            height: 44,
                                                            justifyContent:
                                                                "center",
                                                            alignItems:
                                                                "center",
                                                        }}
                                                        onPress={() =>
                                                            void save({
                                                                folders:
                                                                    state.folders.map(
                                                                        (
                                                                            folder
                                                                        ) =>
                                                                            folder.id ===
                                                                            activeFolder.id
                                                                                ? {
                                                                                      ...folder,
                                                                                      color,
                                                                                  }
                                                                                : folder
                                                                    ),
                                                            })
                                                        }
                                                    >
                                                        <View
                                                            style={{
                                                                width: 30,
                                                                height: 30,
                                                                borderRadius: 15,
                                                                backgroundColor:
                                                                    color,
                                                                borderWidth:
                                                                    selected
                                                                        ? 2
                                                                        : 0,
                                                                borderColor:
                                                                    theme.colors
                                                                        .foreground,
                                                            }}
                                                        />
                                                    </Pressable>
                                                );
                                            }
                                        )}
                                    </View>
                                )}
                                <View
                                    style={{
                                        flexDirection: "row",
                                        flexWrap: "wrap",
                                        marginHorizontal: -4,
                                    }}
                                >
                                    {state.folders
                                        .filter(
                                            (folder) =>
                                                folder.parentId === folderId
                                        )
                                        .map((folder) => (
                                            <Pressable
                                                key={folder.id}
                                                accessibilityRole="button"
                                                onPress={() =>
                                                    setOpened(folder.id)
                                                }
                                                style={{
                                                    width: "50%",
                                                    paddingHorizontal: 4,
                                                    paddingBottom: 12,
                                                    gap: 6,
                                                }}
                                            >
                                                <View style={{ width: "100%" }}>
                                                    <LibraryFolderArtwork
                                                        covers={
                                                            previews.get(
                                                                folder.id
                                                            ) ?? []
                                                        }
                                                        color={folder.color}
                                                    />
                                                    <CollectionPlay
                                                        id={
                                                            "folder:" +
                                                            folder.id
                                                        }
                                                        name={folder.name}
                                                        onPlay={() =>
                                                            rockIt.libraryPlaybackManager.toggleFolder(
                                                                folder.id,
                                                                state
                                                            )
                                                        }
                                                    />
                                                </View>
                                                <Text
                                                    numberOfLines={1}
                                                    style={{
                                                        color: theme.colors
                                                            .foreground,
                                                        textAlign: "center",
                                                    }}
                                                >
                                                    {folder.name}
                                                </Text>
                                            </Pressable>
                                        ))}
                                </View>
                            </>
                        )}
                        {organization.error && (
                            <Text style={{ color: theme.colors.destructive }}>
                                {vocabulary.ERROR}
                            </Text>
                        )}
                        {songSearch.error && (
                            <Pressable
                                accessibilityRole="button"
                                onPress={songSearch.retry}
                            >
                                <Text
                                    style={{ color: theme.colors.destructive }}
                                >
                                    {vocabulary.ERROR} · {vocabulary.RETRY}
                                </Text>
                            </Pressable>
                        )}
                        {!foldersMode &&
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
                                <Text style={{ color: theme.colors.primary }}>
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
                        disabled={selection.busy || !selection.selected.length}
                        onPress={() => void selection.download()}
                    >
                        {selection.busy ? (
                            <ActivityIndicator color={theme.colors.primary} />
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
        filtersContainer: {
            flex: 1,
        },
    });
