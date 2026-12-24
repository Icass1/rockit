"use client";

import { ReactNode, useState, type JSX } from "react";
import { useStore } from "@nanostores/react";
import {
    BasePlaylistWithoutMediasResponse,
    copyFeaturedCollectionToPlaylist,
    EMediaContextAction,
    EMediaContextLocation,
    getMediaSubtitle,
    isFeaturedCollectionId,
    isSearchResult,
    TMediaWithSearch,
    type BaseSearchResultsItem,
} from "@rockit/shared";
import { FeaturedArtwork } from "@rockit/ui";
import { ImagePlus, Info, Pencil } from "lucide-react";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import EditMetadataModal from "@/components/EditMetadata/EditMetadataModal";
import MoveToFolderAction from "@/components/Library/MoveToFolderAction";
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
import GoToAlbumAction from "@/components/MediaContextMenu/actions/GoToAlbumAction";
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
    [EMediaContextAction.GoToAlbum]: GoToAlbumAction,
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

export default function MediaContextMenu({
    children,
    media,
    location,
    listPublicId,
    openOnLeftClick,
    sources,
    triggerClassName,
    onOpenChange,
    onPlay,
    showTimestampCopyLink = false,
}: {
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
}): JSX.Element {
    const $vocabulary = useVocabulary();
    const session = useSession();
    const [loading, setLoading] = useState(false);
    const [infoMedia, setInfoMedia] = useState<TMediaWithSearch | null>(null);
    const [showEditMetadata, setShowEditMetadata] = useState(false);
    const [showRenamePlaylist, setShowRenamePlaylist] = useState(false);
    const [showPlaylistImage, setShowPlaylistImage] = useState(false);
    const $playlists = useStore(rockIt.playlistManager.playlistsAtom);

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

    const isSearch =
        openOnLeftClick !== undefined ? openOnLeftClick : isSearchResult(media);

    const handleAddToPlaylist = async (
        playlist: BasePlaylistWithoutMediasResponse
    ): Promise<void> => {
        if (featured) {
            const currentSession = rockIt.userManager.sessionAtom.get();
            const isCurrent = (): boolean =>
                !!currentSession &&
                rockIt.userManager.sessionAtom.get() === currentSession;
            try {
                const copied = await copyFeaturedCollectionToPlaylist(
                    Http,
                    activeMedia.publicId,
                    playlist.publicId,
                    isCurrent
                );
                if (copied && isCurrent())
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
                const result = await Http.addMediaToPlaylistAsync(
                    playlist.publicId,
                    { mediaPublicId: activeMedia.publicId }
                );
                if (result.isOk()) {
                    rockIt.notificationManager.notifySuccess(
                        $vocabulary.ADDED_TO_PLAYLIST
                    );
                } else {
                    rockIt.notificationManager.notifyError(
                        $vocabulary.FAILED_TO_ADD_MEDIA_TO_PLAYLIST
                    );
                }
                return;
            }
            await rockIt.playlistManager.addUrlToPlaylistAsync(
                activeMedia.providerUrl,
                playlist.publicId
            );
        } else {
            await rockIt.playlistManager.addMediaToPlaylist(
                activeMedia,
                playlist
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
            <ContextMenu onOpenChange={onOpenChange}>
                <ContextMenuTrigger
                    openOnLeftClick={isSearch}
                    className={triggerClassName}
                >
                    {children}
                </ContextMenuTrigger>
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
                    {location === EMediaContextLocation.LIBRARY &&
                        activeMedia.publicId && (
                            <MoveToFolderAction
                                item={{
                                    kind: "media",
                                    publicId: activeMedia.publicId,
                                    name: activeMedia.name,
                                }}
                            />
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
            </ContextMenu>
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
