"use client";

import { ReactNode, useContext, useState, type JSX } from "react";
import {
    BasePlaylistWithoutMediasResponse,
    EMediaContextAction,
    EMediaContextLocation,
    getMediaSubtitle,
    isFeaturedCollectionId,
    isSearchResult,
    TMediaWithSearch,
    type BaseSearchResultsItem,
} from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import {
    SyncClientContext,
    useLibraryPlaylists,
} from "@rockit/ui/headless/sync";
import { ImagePlus, Info, Pencil } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import EditMetadataModal from "@/components/EditMetadata/EditMetadataModal";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import AddToPlaylistAction, {
    AddToPlaylistAndDownloadAction,
} from "@/components/MediaContextMenu/actions/AddToPlaylistAction";
import CollectionLikeAction from "@/components/MediaContextMenu/actions/CollectionLikeAction";
import CopyLinkAction from "@/components/MediaContextMenu/actions/CopyLinkAction";
import DeleteMediaFileAction from "@/components/MediaContextMenu/actions/DeleteAction";
import {
    DownloadAction,
    DownloadSearchResultAction,
    DownloadSearchResultAndAddToLibraryAction,
    DownloadSearchResultAndPlayAction,
    DownloadZipAction,
    RetryDownloadAction,
} from "@/components/MediaContextMenu/actions/DownloadActions";
import DownloadListAction from "@/components/MediaContextMenu/actions/DownloadListAction";
import EditMetadataAction from "@/components/MediaContextMenu/actions/EditMetadataAction";
import {
    AddToLibraryAction,
    RemoveFromLibraryAction,
} from "@/components/MediaContextMenu/actions/LibraryActions";
import {
    AddQueueRandomAction,
    AddToQueueBottomAction,
    AddToQueueTopAction,
    PlayListAction,
} from "@/components/MediaContextMenu/actions/ListQueueActions";
import NavigateAction from "@/components/MediaContextMenu/actions/NavigateAction";
import PinNavigationAction from "@/components/MediaContextMenu/actions/PinNavigationAction";
import PlayAction from "@/components/MediaContextMenu/actions/PlayAction";
import RedownloadAction from "@/components/MediaContextMenu/actions/RedownloadAction";
import RemoveFromPlaylistAction from "@/components/MediaContextMenu/actions/RemoveFromPlaylistAction";
import SaveOfflineAction from "@/components/MediaContextMenu/actions/SaveOfflineAction";
import SaveOfflineListAction from "@/components/MediaContextMenu/actions/SaveOfflineListAction";
import ShareAction from "@/components/MediaContextMenu/actions/ShareAction";
import SimilarSongsAction from "@/components/MediaContextMenu/actions/SimilarSongsAction";
import SongLikeAction from "@/components/MediaContextMenu/actions/SongLikeAction";
import {
    AddSongQueueRandomAction,
    AddSongToQueueBottomAction,
    AddSongToQueueTopAction,
    RemoveFromQueueAction,
} from "@/components/MediaContextMenu/actions/SongQueueActions";
import {
    getActionsForMedia,
    type ActionDef,
} from "@/components/MediaContextMenu/mediaContextMenuActions";
import MediaInfoDialog from "@/components/MediaInfo/MediaInfoDialog";
import PlaylistImageDialog from "@/components/Playlist/PlaylistImageDialog";
import RenamePlaylistDialog from "@/components/Playlist/RenamePlaylistDialog";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SearchSourcePicker from "@/components/Search/SearchSourcePicker";
import ContextMenuBody from "@/components/ui/ContextMenu/Body";
import ContextMenuContent from "@/components/ui/ContextMenu/Content";
import ContextMenu from "@/components/ui/ContextMenu/ContextMenu";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";
import ContextMenuSplitter from "@/components/ui/ContextMenu/Splitter";
import ContextMenuTrigger from "@/components/ui/ContextMenu/Trigger";

const actionComponents: Partial<
    Record<EMediaContextAction, React.ComponentType<ActionComponentProps>>
> = {
    [EMediaContextAction.PinNavigation]: PinNavigationAction,
    [EMediaContextAction.Play]: PlayAction,
    [EMediaContextAction.Navigate]: NavigateAction,
    [EMediaContextAction.AddToLibrary]: AddToLibraryAction,
    [EMediaContextAction.RemoveFromLibrary]: RemoveFromLibraryAction,
    [EMediaContextAction.PlayList]: PlayListAction,
    [EMediaContextAction.AddToQueueTop]: AddToQueueTopAction,
    [EMediaContextAction.AddQueueRandom]: AddQueueRandomAction,
    [EMediaContextAction.AddToQueueBottom]: AddToQueueBottomAction,
    [EMediaContextAction.AddSongToQueueTop]: AddSongToQueueTopAction,
    [EMediaContextAction.AddMediaQueueRandom]: AddSongQueueRandomAction,
    [EMediaContextAction.AddMediaToQueueBottom]: AddSongToQueueBottomAction,
    [EMediaContextAction.RemoveFromQueue]: RemoveFromQueueAction,
    [EMediaContextAction.Download]: DownloadAction,
    [EMediaContextAction.DownloadSearchResult]: DownloadSearchResultAction,
    [EMediaContextAction.DownloadSearchResultAndAddToLibrary]:
        DownloadSearchResultAndAddToLibraryAction,
    [EMediaContextAction.DownloadSearchResultAndPlay]:
        DownloadSearchResultAndPlayAction,
    [EMediaContextAction.RetryDownload]: RetryDownloadAction,
    [EMediaContextAction.DownloadList]: DownloadListAction,
    [EMediaContextAction.DownloadZip]: DownloadZipAction,
    [EMediaContextAction.RemoveFromPlaylist]: RemoveFromPlaylistAction,
    [EMediaContextAction.AddToPlaylist]: AddToPlaylistAction,
    [EMediaContextAction.AddToPlaylistAndDownload]:
        AddToPlaylistAndDownloadAction,
    [EMediaContextAction.DeleteMediaFile]: DeleteMediaFileAction,
    [EMediaContextAction.Redownload]: RedownloadAction,
    [EMediaContextAction.EditMetadata]: EditMetadataAction,
    [EMediaContextAction.SaveOffline]: SaveOfflineAction,
    [EMediaContextAction.SimilarToSong]: SimilarSongsAction,
    [EMediaContextAction.DownloadOfflineList]: SaveOfflineListAction,
};

function getMediaCover(media: TMediaWithSearch): string | undefined {
    return media.imageUrl;
}

interface MediaContextMenuProps {
    children: ReactNode;
    media: TMediaWithSearch;
    location: EMediaContextLocation;
    listPublicId?: string;
    openOnLeftClick?: boolean;
    sources?: readonly BaseSearchResultsItem[];
    triggerClassName?: string;
    onOpenChange?: (open: boolean) => void;
    onPlay?: () => void | Promise<void>;
    showTimestampCopyLink?: boolean;
}

/** A media item with its menu, whose contents exist once it is opened. */
export default function MediaContextMenu({
    children,
    openOnLeftClick,
    triggerClassName,
    onOpenChange,
    ...menu
}: MediaContextMenuProps): JSX.Element {
    return (
        <ContextMenu onOpenChange={onOpenChange}>
            <ContextMenuTrigger
                openOnLeftClick={openOnLeftClick ?? isSearchResult(menu.media)}
                className={triggerClassName}
            >
                {children}
            </ContextMenuTrigger>
            <ContextMenuBody>
                <MediaMenu {...menu} />
            </ContextMenuBody>
        </ContextMenu>
    );
}

/** The menu's actions and the dialogs they open. */
function MediaMenu({
    media,
    location,
    listPublicId,
    sources,
    onPlay,
    showTimestampCopyLink = false,
}: Omit<
    MediaContextMenuProps,
    "children" | "openOnLeftClick" | "triggerClassName" | "onOpenChange"
>): JSX.Element {
    const $vocabulary = useVocabulary();
    const session = useSession();
    const [loading, setLoading] = useState(false);
    const [infoMedia, setInfoMedia] = useState<TMediaWithSearch | null>(null);
    const [showEditMetadata, setShowEditMetadata] = useState(false);
    const [showRenamePlaylist, setShowRenamePlaylist] = useState(false);
    const [showPlaylistImage, setShowPlaylistImage] = useState(false);
    const $playlists = useLibraryPlaylists();
    const syncClient = useContext(SyncClientContext);

    const [selectedSource, setSelectedSource] = useState<string>();
    const activeMedia =
        sources?.find((source) => source.providerUrl === selectedSource) ??
        media;
    const featured =
        !isSearchResult(activeMedia) &&
        isFeaturedCollectionId(activeMedia.publicId);
    const visibleActions = getActionsForMedia(activeMedia, location, !!session);
    const ownedPlaylist =
        !isSearchResult(activeMedia) && activeMedia.type === "playlist"
            ? $playlists.find(
                  (playlist) => playlist.publicId === activeMedia.publicId
              )
            : undefined;

    const handleAddToPlaylist = async (
        playlist: BasePlaylistWithoutMediasResponse
    ): Promise<void> => {
        if (featured) {
            if (!syncClient) return;
            const currentSession = rockIt.userManager.sessionAtom.get();
            const isCurrent = (): boolean =>
                !!currentSession &&
                rockIt.userManager.sessionAtom.get() === currentSession;
            try {
                const added =
                    await rockIt.playlistManager.addFeaturedCollectionAsync(
                        syncClient,
                        activeMedia.publicId,
                        playlist.publicId,
                        isCurrent
                    );
                if (added && isCurrent())
                    rockIt.notificationManager.notifySuccess(
                        $vocabulary.ADDED_TO_PLAYLIST
                    );
            } catch {
                if (isCurrent())
                    rockIt.notificationManager.notifyError(
                        $vocabulary.FAILED_TO_ADD_MEDIA_TO_PLAYLIST
                    );
            }
        } else if (isSearchResult(activeMedia)) {
            if (activeMedia.type === "album" && activeMedia.publicId) {
                if (!syncClient) return;
                rockIt.playlistManager.addMedia(syncClient, playlist.publicId, {
                    publicId: activeMedia.publicId,
                    type: "album",
                });
                rockIt.notificationManager.notifySuccess(
                    $vocabulary.ADDED_TO_PLAYLIST
                );
                return;
            }
            // Not in Rockit yet: the server adds it from the provider first.
            await rockIt.playlistManager.addUrlToPlaylistAsync(
                activeMedia.providerUrl,
                playlist.publicId
            );
        } else if (syncClient && activeMedia.type !== "artist") {
            rockIt.playlistManager.addMedia(
                syncClient,
                playlist.publicId,
                activeMedia
            );
        }
    };

    const actionProps: ActionComponentProps = {
        media: activeMedia,
        vocabulary: $vocabulary,
        playlists: $playlists,
        loading,
        setLoading,
        listPublicId,
        onPlay,
        handleAddToPlaylist,
        onEditMetadata: (): void => setShowEditMetadata(true),
    };

    return (
        <>
            <ContextMenuContent
                cover={
                    featured ? (
                        <FeaturedArtwork
                            kind={activeMedia.publicId}
                            size={48}
                        />
                    ) : (
                        getMediaCover(activeMedia)
                    )
                }
                title={activeMedia.name}
                description={getMediaSubtitle(activeMedia)}
            >
                {session &&
                    activeMedia.publicId &&
                    activeMedia.type === "song" && (
                        <SongLikeAction
                            publicId={activeMedia.publicId}
                            vocabulary={$vocabulary}
                        />
                    )}
                {session &&
                    activeMedia.publicId &&
                    (activeMedia.type === "album" ||
                        activeMedia.type === "playlist") && (
                        <CollectionLikeAction {...actionProps} />
                    )}
                {sources &&
                    sources.length > 1 &&
                    isSearchResult(activeMedia) && (
                        <SearchSourcePicker
                            sources={sources}
                            selected={activeMedia.providerUrl}
                            onSelect={setSelectedSource}
                        />
                    )}
                {visibleActions.map((item, index) => {
                    if (item.type === "separator") {
                        return <ContextMenuSplitter key={`sep-${index}`} />;
                    }

                    const action = item as ActionDef;
                    const Component = actionComponents[action.id];
                    if (!Component) return null;

                    return <Component key={action.id} {...actionProps} />;
                })}
                {(activeMedia.type === "song" ||
                    activeMedia.type === "video") && (
                    <ContextMenuOption
                        onClick={() => setInfoMedia(activeMedia)}
                    >
                        <Info className="h-5 w-5" />
                        {$vocabulary.MEDIA_INFO_TITLE}
                    </ContextMenuOption>
                )}
                {ownedPlaylist && (
                    <ContextMenuOption
                        onClick={(): void => setShowRenamePlaylist(true)}
                    >
                        <Pencil className="h-5 w-5" />
                        {$vocabulary.PLAYLIST_RENAME}
                    </ContextMenuOption>
                )}
                {!isSearchResult(activeMedia) && (
                    <CopyLinkAction {...actionProps} />
                )}
                {showTimestampCopyLink &&
                    !isSearchResult(activeMedia) &&
                    (activeMedia.type === "song" ||
                        activeMedia.type === "video") && (
                        <CopyLinkAction {...actionProps} withTimestamp />
                    )}
                {session && !featured && !isSearchResult(activeMedia) && (
                    <ShareAction {...actionProps} />
                )}
                {ownedPlaylist && (
                    <ContextMenuOption
                        onClick={(): void => setShowPlaylistImage(true)}
                    >
                        <ImagePlus className="h-5 w-5" />
                        {$vocabulary.PLAYLIST_IMAGE_CHANGE}
                    </ContextMenuOption>
                )}
            </ContextMenuContent>
            {showEditMetadata && (
                <EditMetadataModal
                    media={media}
                    onClose={(): void => setShowEditMetadata(false)}
                />
            )}
            {infoMedia && (
                <MediaInfoDialog
                    media={infoMedia}
                    onClose={() => setInfoMedia(null)}
                />
            )}
            {showRenamePlaylist && ownedPlaylist && (
                <RenamePlaylistDialog
                    playlist={ownedPlaylist}
                    onClose={(): void => setShowRenamePlaylist(false)}
                />
            )}
            {showPlaylistImage && ownedPlaylist && (
                <PlaylistImageDialog
                    playlist={ownedPlaylist}
                    onClose={(): void => setShowPlaylistImage(false)}
                />
            )}
        </>
    );
}
