import type { JSX } from "react";
import type { BaseSearchResultsItem } from "@/dto";
import { EEvent, isSearchResult } from "@rockit/shared";
import { HardDriveDownload, Play, RefreshCw } from "lucide-react";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { downloadMediaAsZip } from "@/lib/services/downloadZip";
import { useNavigate } from "@/components/Device/DeviceNavigation";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export function DownloadAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element {
    const download = (): void => {
        if (!isSearchResult(media)) rockIt.mediaManager.downloadMedia(media);
    };

    return (
        <ContextMenuOption onClick={download}>
            <HardDriveDownload className="h-5 w-5" />
            {vocabulary.DOWNLOAD}
        </ContextMenuOption>
    );
}

export function RetryDownloadAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element {
    const retryDownload = (): void => {
        if (!isSearchResult(media)) rockIt.mediaManager.downloadMedia(media);
    };

    return (
        <ContextMenuOption onClick={retryDownload}>
            <RefreshCw className="h-5 w-5" />
            {vocabulary.RETRY}
        </ContextMenuOption>
    );
}

export function DownloadSearchResultAndPlayAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element {
    const downloadAndPlay = (): void => {
        rockIt.downloaderManager.downloadSearchResultAndPlayAsync(
            media as BaseSearchResultsItem
        );
    };

    return (
        <ContextMenuOption onClick={downloadAndPlay}>
            <Play className="h-5 w-5" />
            {isSearchResult(media)
                ? vocabulary.SEARCH_PLAY_FROM.replace(
                      "{provider}",
                      media.provider
                  )
                : vocabulary.DOWNLOAD_AND_PLAY}
        </ContextMenuOption>
    );
}

function SearchResultDownloadOption({
    media,
    vocabulary,
    loading,
    setLoading,
    addToLibrary,
}: ActionComponentProps & { addToLibrary: boolean }): JSX.Element {
    const navigate = useNavigate();
    const download = async (): Promise<void> => {
        if (!isSearchResult(media) || loading) return;
        setLoading(true);
        try {
            const result = await Http.startDownloadFromUrl({
                url: media.providerUrl,
                addToPlaylist: false,
                addToLibrary,
                playlistPublicId: null,
            });
            if (!result.isOk()) {
                rockIt.notificationManager.notifyError(result.message);
                return;
            }
            rockIt.notificationManager.notifySuccess(
                vocabulary.DOWNLOAD_STARTED
            );
            const item = result.result.data;
            if (addToLibrary) {
                rockIt.eventManager.dispatchEvent(EEvent.MediaAddedToLibrary, {
                    publicId: item.publicId,
                });
            }
            if (item.type === "album") navigate(item.url);
        } catch {
            rockIt.notificationManager.notifyError(
                vocabulary.ERROR_STARTING_DOWNLOAD
            );
        } finally {
            setLoading(false);
        }
    };

    const from = addToLibrary
        ? vocabulary.SEARCH_DOWNLOAD_AND_ADD_FROM
        : vocabulary.SEARCH_DOWNLOAD_FROM;
    const fallback = addToLibrary
        ? vocabulary.DOWNLOAD_AND_ADD_TO_LIBRARY
        : vocabulary.DOWNLOAD_TO_SERVER;
    return (
        <ContextMenuOption onClick={download} disable={loading}>
            <HardDriveDownload className="h-5 w-5" />
            {isSearchResult(media)
                ? from.replace("{provider}", media.provider)
                : fallback}
        </ContextMenuOption>
    );
}

export function DownloadSearchResultAction(
    props: ActionComponentProps
): JSX.Element {
    return <SearchResultDownloadOption {...props} addToLibrary={false} />;
}

export function DownloadSearchResultAndAddToLibraryAction(
    props: ActionComponentProps
): JSX.Element {
    return <SearchResultDownloadOption {...props} addToLibrary />;
}

export function DownloadZipAction({
    media,
    vocabulary,
    loading,
    setLoading,
}: ActionComponentProps): JSX.Element {
    // Packaging runs on the server and can take a while, so the option stays
    // disabled until it finishes instead of queueing another archive.
    const downloadZip = async (): Promise<void> => {
        setLoading(true);
        try {
            await downloadMediaAsZip([media], media.name);
        } finally {
            setLoading(false);
        }
    };

    return (
        <ContextMenuOption onClick={downloadZip} disable={loading}>
            <HardDriveDownload className="h-5 w-5" />
            {media.type === "song"
                ? vocabulary.DOWNLOAD
                : vocabulary.DOWNLOAD_ZIP}
        </ContextMenuOption>
    );
}
