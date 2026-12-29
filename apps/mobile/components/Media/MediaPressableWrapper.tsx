import { memo, useCallback, useEffect, useRef, useState } from "react";
import useHandlePlay from "@/callbacks/handlePlay";
import { capabilities } from "@/platform/capabilities";
import {
    copyPublicMediaLink,
    copyPublicMediaLinkAtCurrentTime,
} from "@/services/publicSharing";
import {
    BaseSearchResultsItem,
    copyFeaturedCollectionToPlaylist,
    downloadCollectionOffline,
    EEvent,
    EventManager,
    getAllPlayableMedia,
    getMediaAlbum,
    getMediaAudioUrl,
    getMediaSubtitle,
    getMediaVideoUrl,
    getSearchAlbumPath,
    getSearchCollectionPath,
    getSearchPlaybackId,
    isFeaturedCollectionId,
    isList,
    isPlayable,
    isQueueable,
    isSearchResult,
    isSong,
    isVideo,
    redownloadMedia,
    TMedia,
} from "@rockit/shared";
import { useDesignTheme } from "@rockit/ui";
import {
    Check,
    CheckSquare,
    Download,
    ExternalLink,
    FileArchive,
    FolderInput,
    Globe,
    HardDriveDownload,
    Heart,
    Info,
    Link,
    ListEnd,
    ListMinus,
    ListStart,
    Music,
    Pencil,
    Pin,
    PinOff,
    Play,
    PlusCircle,
    Radio,
    Share2,
    Shuffle,
    Square,
} from "@rockit/ui/icons";
import { Pressable, View } from "react-native";
import { useExportDownload } from "@/hooks/useExportDownload";
import {
    ContextMenuConfig,
    ContextMenuOption,
    useContextMenu,
} from "@/lib/ContextMenuContext";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { useSheet } from "@/lib/SheetContext";
import { logSheetDebug } from "@/lib/sheetDebug";
import { mediaStorage } from "@/lib/storage/mediaStorage";
import { toasterManager } from "@/lib/toasterManager";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import { webSocketManager } from "@/lib/webSocketManager";
import EditMetadataModal from "@/components/EditMetadata/EditMetadataModal";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import {
    canSelectForZip,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import { toggleCurrent } from "@/components/Media/Playback";
import MediaInfoContent from "@/components/MediaInfo/MediaInfoContent";

interface MediaCardProps {
    media: TMedia | BaseSearchResultsItem;
    sources?: readonly BaseSearchResultsItem[];
    allMedia: TMedia[];
    children: React.ReactNode;
    extraOptions?: ContextMenuOption[];
    listPublicId?: string;
    menuOnly?: boolean;
    openInitially?: boolean;
    showTimestampCopyLink?: boolean;
    renderTrigger?: (open: () => void) => React.ReactNode;
    onPress?: () => void;
}

const MediaPressableWrapper = memo(function MediaPressableWrapper({
    media,
    sources,
    allMedia,
    children,
    extraOptions,
    listPublicId,
    menuOnly,
    renderTrigger,
    openInitially,
    showTimestampCopyLink,
    onPress,
}: MediaCardProps) {
    const selection = useLibrarySelection();
    const libraryFolders = useLibraryFoldersContext();
    const exportDownload = useExportDownload();
    const theme = useDesignTheme();
    const { show, hide } = useContextMenu();
    const { open: openSheet, close: closeSheet } = useSheet();
    const { vocabulary } = useVocabulary();
    const router = useTypedRouter();
    const handlePlay = useHandlePlay();
    const pendingSearchDownloads = useRef(new Set<string>());
    const selectedSource = useRef<string>(undefined);
    const [editMetadataMedia, setEditMetadataMedia] = useState<TMedia | null>(
        null
    );

    /** Build a "song radio" playlist from Rockit's own /related endpoint and
     * open it, mirroring the web context-menu action. Only songs already on
     * the server are added — the rest have no audio to play. */
    const buildSimilarSongsPlaylist = useCallback(
        async (song: TMedia): Promise<void> => {
            const relatedRes = await Http.getRelatedSongs(song.publicId, 20);
            const playable = relatedRes.isOk()
                ? relatedRes.result.songs.filter((s): boolean => s.downloaded)
                : [];

            if (playable.length === 0) {
                toasterManager.notifyWarn(vocabulary.NO_SIMILAR_SONGS_FOUND);
                return;
            }

            const playlistRes = await Http.createPlaylistAsync({
                name: `${vocabulary.SIMILAR_TO_SONG_PLAYLIST_PREFIX} ${song.name}`,
                description: null,
                isPublic: true,
            });
            if (!playlistRes.isOk()) {
                toasterManager.notifyError(vocabulary.ERROR_CREATING_PLAYLIST);
                return;
            }

            const playlistPublicId = playlistRes.result.publicId;
            await Promise.all(
                playable.map((s) =>
                    Http.addMediaToPlaylistAsync(playlistPublicId, {
                        mediaPublicId: s.publicId,
                    })
                )
            );

            toasterManager.notifySuccess(
                vocabulary.SIMILAR_SONGS_PLAYLIST_CREATED
            );
            router.push(`/playlist/${playlistPublicId}`);
        },
        [vocabulary, router]
    );

    const buildMainMenu = useCallback(
        (media: TMedia | BaseSearchResultsItem): ContextMenuConfig => {
            const options: ContextMenuOption[] = [];
            const linkOptions: ContextMenuOption[] = [];
            if (!isSearchResult(media)) {
                linkOptions.push({
                    label: vocabulary.SHARING_COPY_LINK,
                    icon: Link,
                    onPress: () => {
                        hide();
                        void copyPublicMediaLink(media);
                    },
                });
                if (
                    showTimestampCopyLink &&
                    (media.type === "song" || media.type === "video")
                ) {
                    linkOptions.push({
                        label: vocabulary.SHARING_COPY_LINK_AT_CURRENT_TIME,
                        icon: Link,
                        onPress: () => {
                            hide();
                            void copyPublicMediaLinkAtCurrentTime(media);
                        },
                    });
                }
            }
            if (!rockIt.userManager.loggedInAtom.get())
                // Every other action changes or reads account data.
                return {
                    imageUrl: media.imageUrl,
                    title: media.name,
                    subtitle: getMediaSubtitle(media),
                    options: linkOptions,
                };
            if (isSearchResult(media) && sources && sources.length > 1) {
                options.push({
                    label: `${vocabulary.SEARCH_CHOOSE_SOURCE} · ${media.provider}`,
                    icon: Globe,
                    showArrow: true,
                    onPress: () =>
                        show({
                            title: vocabulary.SEARCH_CHOOSE_SOURCE,
                            subtitle: media.name,
                            backAction: () => show(buildMainMenu(media)),
                            options: sources.map((source) => ({
                                label: source.downloaded
                                    ? `${source.provider} · ${vocabulary.SEARCH_SOURCE_DOWNLOADED}`
                                    : source.provider,
                                icon:
                                    source.providerUrl === media.providerUrl
                                        ? Check
                                        : Globe,
                                onPress: () => {
                                    selectedSource.current = source.providerUrl;
                                    show(buildMainMenu(source));
                                },
                            })),
                        }),
                });
            }
            if (isSearchResult(media) && media.type === "album") {
                const albumPath = getSearchAlbumPath(media);
                if (albumPath) {
                    options.push({
                        label: vocabulary.GO_TO_ALBUM,
                        icon: ExternalLink,
                        onPress: () => {
                            hide();
                            router.push(albumPath);
                        },
                    });
                }
                const publicId = media.publicId;
                if (publicId && media.downloaded) {
                    options.push({
                        label: vocabulary.PLAY,
                        icon: Play,
                        onPress: () => {
                            hide();
                            void rockIt.queueManager.playCollection(publicId);
                        },
                    });
                }
            }
            if (
                isSearchResult(media) &&
                (media.type === "album" ||
                    media.type === "song" ||
                    media.type === "video") &&
                !media.downloaded &&
                media.providerUrl
            ) {
                const download = async (addToLibrary: boolean) => {
                    const pending = pendingSearchDownloads.current;
                    if (pending.has(media.providerUrl)) return;
                    pending.add(media.providerUrl);
                    hide();
                    try {
                        const result = await Http.startDownloadFromUrl({
                            url: media.providerUrl,
                            addToLibrary,
                            addToPlaylist: false,
                            playlistPublicId: null,
                        });
                        if (!result.isOk()) {
                            toasterManager.notifyError(result.message);
                            return;
                        }
                        const downloaded = result.result.data;
                        if (addToLibrary) {
                            EventManager.getInstance().dispatchEvent(
                                EEvent.MediaAddedToLibrary,
                                { publicId: downloaded.publicId }
                            );
                        }
                        toasterManager.notifySuccess(
                            vocabulary.DOWNLOAD_STARTED
                        );
                        if (downloaded.type === "album")
                            router.push(downloaded.url);
                    } catch {
                        toasterManager.notifyError(
                            vocabulary.ERROR_STARTING_DOWNLOAD
                        );
                    } finally {
                        pending.delete(media.providerUrl);
                    }
                };
                options.push(
                    {
                        label: vocabulary.SEARCH_DOWNLOAD_FROM.replace(
                            "{provider}",
                            media.provider
                        ),
                        icon: HardDriveDownload,
                        onPress: () => void download(false),
                    },
                    {
                        label: vocabulary.SEARCH_DOWNLOAD_AND_ADD_FROM.replace(
                            "{provider}",
                            media.provider
                        ),
                        icon: HardDriveDownload,
                        onPress: () => void download(true),
                    },
                    {
                        label: vocabulary.ADD_TO_PLAYLIST_AND_DOWNLOAD,
                        icon: PlusCircle,
                        showArrow: true,
                        onPress: () => showPlaylistPicker(media, true),
                    }
                );
            }
            if (media.type === "song" || media.type === "video") {
                options.push({
                    label: vocabulary.MEDIA_INFO_TITLE,
                    icon: Info,
                    onPress: () => {
                        hide();
                        openSheet({
                            content: (
                                <MediaInfoContent
                                    media={media}
                                    onClose={closeSheet}
                                />
                            ),
                            snapPoints: ["85%"],
                            scrollable: true,
                            debugLabel: "media-info",
                        });
                    },
                });
            }
            if (!isSearchResult(media)) {
                const item = {
                    kind: "media" as const,
                    publicId: media.publicId,
                    name: media.name,
                };
                if (libraryFolders?.canMove(item))
                    options.push({
                        label: vocabulary.LIBRARY_MOVE_TO_FOLDER,
                        icon: FolderInput,
                        showArrow: true,
                        onPress: () =>
                            libraryFolders.showDestinations(item, () =>
                                show(buildMainMenu(media))
                            ),
                    });
            }
            if (selection && !isSearchResult(media) && canSelectForZip(media))
                options.push({
                    label: vocabulary.LIBRARY_SELECT_ITEMS,
                    icon: CheckSquare,
                    onPress: () => {
                        hide();
                        selection.start(media.publicId);
                    },
                });

            if (!isSearchResult(media) && canSelectForZip(media))
                options.push({
                    label: isSong(media)
                        ? vocabulary.DOWNLOAD
                        : vocabulary.DOWNLOAD_ZIP,
                    icon: FileArchive,
                    onPress: () => {
                        hide();
                        void exportDownload([media.publicId], media.name);
                    },
                });

            if (!isFeaturedCollectionId(media.publicId ?? ""))
                options.push({
                    label: vocabulary.ADD_TO_LIBRARY,
                    icon: Heart,
                    onPress: async () => {
                        hide();
                        try {
                            let publicId = media.publicId;
                            if (publicId) {
                                const response =
                                    await Http.addMediaToLibrary(publicId);
                                if (!response.isOk()) {
                                    toasterManager.notifyError(
                                        vocabulary.FAILED_TO_ADD_MEDIA_TO_LIBRARY
                                    );
                                    return;
                                }
                            } else {
                                const response = await Http.addFromUrlAsync({
                                    url: media.providerUrl,
                                    addToLibrary: true,
                                    addToPlaylist: false,
                                    playlistPublicId: null,
                                });
                                if (!response.isOk()) {
                                    toasterManager.notifyError(
                                        vocabulary.FAILED_TO_ADD_MEDIA_TO_LIBRARY
                                    );
                                    return;
                                }
                                publicId = response.result.data.publicId;
                            }
                            toasterManager.notifySuccess(
                                vocabulary.MEDIA_ADDED_TO_LIBRARY
                            );
                            EventManager.getInstance().dispatchEvent(
                                EEvent.MediaAddedToLibrary,
                                { publicId }
                            );
                        } catch {
                            toasterManager.notifyError(
                                vocabulary.FAILED_TO_ADD_MEDIA_TO_LIBRARY
                            );
                        }
                    },
                });

            options.push({
                label: vocabulary.ADD_MEDIA_TO_PLAYLIST,
                icon: PlusCircle,
                showArrow: true,
                onPress: () => showPlaylistPicker(media),
            });

            if (!isSearchResult(media) && isPlayable(media)) {
                options.push({
                    label: vocabulary.PLAY,
                    icon: Play,
                    onPress: () => {
                        if (listPublicId)
                            void rockIt.queueManager.playCollection(
                                listPublicId,
                                media.publicId,
                                media
                            );
                        else handlePlay(media, getAllPlayableMedia(allMedia));
                        hide();
                    },
                });
            }

            const album =
                !isSearchResult(media) && isPlayable(media)
                    ? getMediaAlbum(media)
                    : undefined;
            if (album?.url) {
                options.push({
                    label: vocabulary.GO_TO_ALBUM,
                    icon: ExternalLink,
                    onPress: () => {
                        hide();
                        // The full player covers the page being opened.
                        rockIt.playerUIManager.hide();
                        router.push(album.url);
                    },
                });
            }

            if (!isSearchResult(media) && isSong(media)) {
                options.push({
                    label: vocabulary.SIMILAR_TO_SONG,
                    icon: Radio,
                    onPress: () => {
                        hide();
                        void buildSimilarSongsPlaylist(media);
                    },
                });
            }

            if (!isSearchResult(media) && isQueueable(media)) {
                options.push({
                    label: vocabulary.ADD_SONG_TO_QUEUE,
                    icon: ListStart,
                    onPress: () => {
                        rockIt.queueManager.addMediaNext(media);
                        hide();
                    },
                });
                options.push({
                    label: vocabulary.ADD_LIST_RANDOMLY,
                    icon: Shuffle,
                    onPress: () => {
                        rockIt.queueManager.addMediaRandom(media);
                        hide();
                    },
                });
                options.push({
                    label: vocabulary.ADD_LIST_TO_BOTTOM,
                    icon: ListEnd,
                    onPress: () => {
                        rockIt.queueManager.addMediaToEnd(media);
                        hide();
                    },
                });
            }

            if (!isSearchResult(media) && isList(media)) {
                options.push({
                    label: vocabulary.PLAY,
                    icon: Play,
                    onPress: () => {
                        hide();
                        void rockIt.queueManager.playCollection(media.publicId);
                    },
                });
                options.push({
                    label: vocabulary.ADD_LIST_TO_QUEUE,
                    icon: ListStart,
                    onPress: () => {
                        hide();
                        rockIt.queueManager.addListToQueueTopAsync(media);
                    },
                });
                options.push({
                    label: vocabulary.ADD_LIST_RANDOMLY,
                    icon: Shuffle,
                    onPress: () => {
                        hide();
                        rockIt.queueManager.addListToQueueRandomAsync(media);
                    },
                });
                options.push({
                    label: vocabulary.ADD_LIST_TO_BOTTOM,
                    icon: ListEnd,
                    onPress: () => {
                        hide();
                        rockIt.queueManager.addListToQueueBottomAsync(media);
                    },
                });
            }

            if (!isSearchResult(media) && isList(media)) {
                options.push({
                    label: vocabulary.DOWNLOAD_LIST_TO_DEVICE,
                    icon: Download,
                    onPress: async () => {
                        hide();
                        const session = rockIt.userManager.sessionAtom.get();
                        const isCurrent = () =>
                            !!session &&
                            rockIt.userManager.sessionAtom.get() === session;
                        try {
                            toasterManager.notifyInfo(
                                vocabulary.DOWNLOAD_STARTED
                            );
                            const count = await downloadCollectionOffline(
                                Http,
                                media.publicId,
                                {
                                    isCurrent,
                                    save: async (song, collections) => {
                                        const local =
                                            await mediaStorage.downloadSong(
                                                song.publicId,
                                                song.audioUrl!,
                                                song.imageUrl,
                                                song.name,
                                                song,
                                                collections
                                            );
                                        if (!isCurrent()) return;
                                        if (!local)
                                            throw new Error(
                                                "Offline save failed"
                                            );
                                        EventManager.getInstance().dispatchEvent(
                                            EEvent.MediaDownloaded,
                                            { publicId: song.publicId }
                                        );
                                    },
                                }
                            );
                            if (isCurrent()) {
                                if (count)
                                    toasterManager.notifySuccess(
                                        `${count} ${vocabulary.OFFLINE_DOWNLOAD_SUMMARY}`
                                    );
                                else
                                    toasterManager.notifyWarn(
                                        vocabulary.NO_SONGS
                                    );
                            }
                        } catch {
                            if (isCurrent())
                                toasterManager.notifyError(
                                    vocabulary.ERROR_STARTING_DOWNLOAD
                                );
                        }
                    },
                });
            }

            if (
                !isSearchResult(media) &&
                (isSong(media) || (isVideo(media) && capabilities.offlineVideo))
            ) {
                options.push({
                    label: vocabulary.DOWNLOAD_MEDIA_TO_DEVICE,
                    icon: Download,
                    onPress: async () => {
                        hide();
                        try {
                            toasterManager.notifyInfo(
                                vocabulary.DOWNLOAD_STARTED
                            );

                            let url: string | null | undefined;

                            if (isVideo(media)) url = getMediaVideoUrl(media);
                            else if (isSong(media))
                                url = getMediaAudioUrl(media);
                            else url = null;

                            if (!url) {
                                toasterManager.notifyError(
                                    vocabulary.ERROR_STARTING_DOWNLOAD
                                );
                                return;
                            }

                            let localPath;

                            if (isVideo(media))
                                localPath = await mediaStorage.downloadVideo(
                                    media.publicId,
                                    url
                                );
                            if (isSong(media))
                                localPath = await mediaStorage.downloadSong(
                                    media.publicId,
                                    url,
                                    media.imageUrl,
                                    media.name,
                                    media
                                );

                            if (localPath) {
                                EventManager.getInstance().dispatchEvent(
                                    EEvent.MediaDownloaded,
                                    { publicId: media.publicId }
                                );
                                toasterManager.notifySuccess(
                                    vocabulary.MEDIA_ADDED_TO_LIBRARY
                                );
                            } else {
                                toasterManager.notifyError(
                                    vocabulary.ERROR_STARTING_DOWNLOAD
                                );
                            }
                        } catch (e) {
                            console.error("Download failed:", e);
                            toasterManager.notifyError(
                                vocabulary.ERROR_STARTING_DOWNLOAD
                            );
                        }
                    },
                });
            }

            if (
                !isSearchResult(media) &&
                (media.type === "song" ||
                    media.type === "video" ||
                    media.type === "album" ||
                    media.type === "artist")
            ) {
                options.push({
                    label: vocabulary.EDIT_METADATA,
                    icon: Pencil,
                    onPress: () => {
                        hide();
                        setEditMetadataMedia(media);
                    },
                });
            }

            if (!isSearchResult(media) && listPublicId) {
                options.push({
                    label: vocabulary.REMOVE_FROM_PLAYLIST,
                    icon: ListMinus,
                    destructive: true,
                    onPress: async () => {
                        hide();
                        const response =
                            await Http.removeMediaFromPlaylistAsync(
                                listPublicId,
                                media.publicId
                            );

                        if (response.isOk()) {
                            toasterManager.notifySuccess(
                                `${media.name} ${vocabulary.REMOVE_FROM_PLAYLIST}`
                            );
                        } else {
                            toasterManager.notifyError(response.message);
                        }
                    },
                });
            }

            if (
                !isSearchResult(media) &&
                ["album", "playlist", "artist"].includes(media.type)
            ) {
                const pinned = rockIt.navigationPinsManager.pinsAtom
                    .get()
                    .some((pin) => pin.publicId === media.publicId);
                options.push({
                    label: pinned ? vocabulary.NAV_UNPIN : vocabulary.NAV_PIN,
                    icon: pinned ? PinOff : Pin,
                    onPress: () => {
                        hide();
                        void rockIt.navigationPinsManager.setPinnedAsync(
                            media.publicId,
                            !pinned
                        );
                    },
                });
            }

            options.push(...linkOptions);

            if (
                !isSearchResult(media) &&
                !isFeaturedCollectionId(media.publicId)
            ) {
                options.push({
                    label: vocabulary.FRIENDS_SHARE,
                    icon: Share2,
                    onPress: () => {
                        hide();
                        rockIt.sharingManager.compose(media.publicId);
                    },
                });
            }

            if (
                !isSearchResult(media) &&
                ["song", "video", "album"].includes(media.type)
            ) {
                options.push({
                    label: vocabulary.REDOWNLOAD,
                    icon: HardDriveDownload,
                    onPress: async () => {
                        hide();
                        try {
                            const username =
                                rockIt.userManager.sessionAtom.get()?.username;
                            await redownloadMedia(
                                Http,
                                media,
                                () =>
                                    !!username &&
                                    rockIt.userManager.sessionAtom.get()
                                        ?.username === username
                            );
                            toasterManager.notifySuccess(
                                vocabulary.DOWNLOAD_STARTED
                            );
                        } catch {
                            toasterManager.notifyError(
                                vocabulary.ERROR_STARTING_DOWNLOAD
                            );
                        }
                    },
                });
            }

            if (extraOptions) {
                options.push(...extraOptions);
            }

            return {
                collectionId:
                    media.type === "album" || media.type === "playlist"
                        ? (media.publicId ?? undefined)
                        : undefined,
                songId:
                    media.type === "song"
                        ? (media.publicId ?? undefined)
                        : undefined,
                imageUrl: media.imageUrl,
                title: media.name,
                featuredKind: [
                    "liked",
                    "recent-mix",
                    "most-listened",
                    "latest-downloads",
                    "year-recap",
                    "last-month",
                ].includes(media.publicId ?? "")
                    ? (media.publicId ?? undefined)
                    : undefined,
                subtitle: getMediaSubtitle(media),
                options: options,
            };
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            hide,
            show,
            openSheet,
            closeSheet,
            extraOptions,
            listPublicId,
            vocabulary,
            selection,
            libraryFolders,
            exportDownload,
            router,
            sources,
            showTimestampCopyLink,
        ]
    );

    const showPlaylistPicker = useCallback(
        async (item: TMedia | BaseSearchResultsItem, download = false) => {
            let playlists: {
                publicId: string;
                name: string;
                imageUrl: string;
            }[] = [];
            const res = await Http.getUserPlaylistsAsync();

            if (res.isOk()) playlists = res.result.playlists;
            else {
                toasterManager.notifyError(
                    vocabulary.FAILED_TO_FETCH_PLAYLISTS
                );
                return;
            }

            show({
                imageUrl: item.imageUrl,
                title: download
                    ? vocabulary.ADD_TO_PLAYLIST_AND_DOWNLOAD
                    : vocabulary.ADD_MEDIA_TO_PLAYLIST,
                subtitle: item.name,
                backAction: () => show(buildMainMenu(item)),
                options: playlists.map((pl) => ({
                    label: pl.name,
                    icon: Music,
                    onPress: async () => {
                        hide();
                        const publicId = item.publicId;
                        if (
                            publicId &&
                            (!isSearchResult(item) ||
                                (item.type === "album" && !download))
                        ) {
                            const session =
                                rockIt.userManager.sessionAtom.get();
                            const isCurrent = () =>
                                !!session &&
                                rockIt.userManager.sessionAtom.get() ===
                                    session;
                            try {
                                let addedId = publicId;
                                if (isFeaturedCollectionId(publicId)) {
                                    const copied =
                                        await copyFeaturedCollectionToPlaylist(
                                            Http,
                                            publicId,
                                            pl.publicId,
                                            isCurrent
                                        );
                                    if (!copied) return;
                                    addedId = copied;
                                } else {
                                    const result =
                                        await Http.addMediaToPlaylistAsync(
                                            pl.publicId,
                                            { mediaPublicId: publicId }
                                        );
                                    if (!result.isOk())
                                        throw new Error(result.message);
                                }
                                if (
                                    rockIt.userManager.sessionAtom.get() !==
                                    session
                                )
                                    return;
                                EventManager.getInstance().dispatchEvent(
                                    EEvent.MediaAddedToPlaylist,
                                    {
                                        publicId: addedId,
                                        playlistPublicId: pl.publicId,
                                        position: 0,
                                    }
                                );
                                toasterManager.notifySuccess(
                                    vocabulary.ADDED_TO_PLAYLIST
                                );
                            } catch {
                                if (
                                    rockIt.userManager.sessionAtom.get() !==
                                    session
                                )
                                    return;
                                toasterManager.notifyError(
                                    vocabulary.FAILED_TO_ADD_MEDIA_TO_PLAYLIST
                                );
                            }
                            return;
                        }
                        const payload = {
                            url: item.providerUrl,
                            addToPlaylist: true,
                            addToLibrary: false,
                            playlistPublicId: pl.publicId,
                        };
                        const response = download
                            ? await Http.startDownloadFromUrl(payload)
                            : await Http.addFromUrlAsync(payload);
                        if (response.isOk()) {
                            toasterManager.notifySuccess(
                                download
                                    ? vocabulary.DOWNLOAD_STARTED
                                    : `${item.name} ${vocabulary.ADDED_TO_PLAYLIST}`
                            );
                        } else {
                            toasterManager.notifyError(
                                vocabulary.FAILED_TO_ADD_MEDIA_TO_PLAYLIST
                            );
                            return;
                        }

                        EventManager.getInstance().dispatchEvent(
                            EEvent.MediaAddedToPlaylist,
                            {
                                publicId: response.result.data.publicId,
                                playlistPublicId: pl.publicId,
                                position: 0,
                            }
                        );
                    },
                })),
            });
        },
        [vocabulary, show, hide, buildMainMenu]
    );

    const handleLongPress = useCallback(() => {
        logSheetDebug("media.longPress", {
            isSearchResult: isSearchResult(media),
            menuOnly: !!menuOnly,
        });
        if (
            !isSearchResult(media) ||
            sources?.length ||
            getSearchCollectionPath(media) ||
            getSearchPlaybackId(media)
        ) {
            const active =
                sources?.find(
                    (source) => source.providerUrl === selectedSource.current
                ) ?? media;
            show(buildMainMenu(active));
        }
    }, [media, menuOnly, show, buildMainMenu, sources]);

    const handlePress = useCallback(() => {
        if (selection?.active) {
            if (!isSearchResult(media) && canSelectForZip(media))
                selection.toggle(media.publicId);
            return;
        }
        if (!isSearchResult(media)) {
            webSocketManager.sendMediaClicked({
                mediaPublicId: media.publicId,
            });
        }
        if (onPress) {
            onPress();
            return;
        }
        const path = isSearchResult(media)
            ? getSearchCollectionPath(media)
            : undefined;
        const id = isSearchResult(media)
            ? getSearchPlaybackId(media)
            : undefined;
        if (!menuOnly && path) {
            router.push(path);
        } else if (!menuOnly && id) {
            if (toggleCurrent(id)) return;
            if (media.type === "radio")
                void rockIt.stationManager.playStationByPublicId(id);
            else void rockIt.sharingManager.playSharedMedia(id);
        } else if (menuOnly || isSearchResult(media)) {
            const active =
                sources?.find(
                    (source) => source.providerUrl === selectedSource.current
                ) ?? media;
            show(buildMainMenu(active));
        } else if (isPlayable(media)) {
            if (toggleCurrent(media.publicId)) return;
            if (listPublicId)
                void rockIt.queueManager.playCollection(
                    listPublicId,
                    media.publicId,
                    media
                );
            else handlePlay(media, getAllPlayableMedia(allMedia));
        } else if (isList(media) || media.type === "artist") {
            router.push(media.url);
        }
    }, [
        media,
        allMedia,
        router,
        show,
        buildMainMenu,
        handlePlay,
        menuOnly,
        onPress,
        listPublicId,
        selection,
        sources,
    ]);

    const openedInitially = useRef(false);
    useEffect(() => {
        if (openInitially && !openedInitially.current) {
            openedInitially.current = true;
            handleLongPress();
        }
    }, [openInitially, handleLongPress]);

    return (
        <>
            {renderTrigger ? (
                renderTrigger(handleLongPress)
            ) : (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={media.name}
                    aria-pressed={
                        selection?.active && !isSearchResult(media)
                            ? selection.selected.includes(media.publicId)
                            : undefined
                    }
                    accessibilityState={{
                        selected:
                            !isSearchResult(media) &&
                            !!selection?.selected.includes(media.publicId),
                    }}
                    onPress={handlePress}
                    onLongPress={handleLongPress}
                    delayLongPress={250}
                    style={({ pressed }) =>
                        pressed && { transform: [{ scale: 0.98 }] }
                    }
                >
                    {children}
                    {selection?.active &&
                        canSelectForZip(media) &&
                        !isSearchResult(media) && (
                            <View
                                pointerEvents="none"
                                style={{
                                    position: "absolute",
                                    top: theme.spacing.sm,
                                    right: theme.spacing.sm,
                                    padding: theme.spacing.xs,
                                    borderRadius: theme.radius.sm,
                                    backgroundColor: theme.colors.background,
                                }}
                            >
                                {selection.selected.includes(media.publicId) ? (
                                    <CheckSquare color={theme.colors.primary} />
                                ) : (
                                    <Square color={theme.colors.foreground} />
                                )}
                            </View>
                        )}
                </Pressable>
            )}
            {editMetadataMedia && (
                <EditMetadataModal
                    visible={!!editMetadataMedia}
                    media={editMetadataMedia}
                    onClose={(): void => setEditMetadataMedia(null)}
                />
            )}
        </>
    );
});

export default MediaPressableWrapper;
