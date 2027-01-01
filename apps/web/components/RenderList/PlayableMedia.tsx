import { useCallback, type JSX } from "react";
import Image from "next/image";
import { BaseArtistResponse } from "@/dto";
import { useStore } from "@nanostores/react";
import { EMediaContextLocation } from "@rockit/shared";
import {
    getMediaDuration,
    isDownloadable,
    isSong,
    isVideo,
    TMedia,
    TPlayableMedia,
} from "@rockit/shared/models/types/media";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import { getTime } from "@/lib/utils/getTime";
import Artists from "@/components/Artists/Artists";
import { DownloadStatusIcon } from "@/components/DownloadStatusIcon/DownloadStatusIcon";
import LikeButton from "@/components/LikeButton/LikeButton";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { OfflineIndicator } from "@/components/OfflineIndicator/OfflineIndicator";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import ProviderTag from "@/components/ProviderTag/ProviderTag";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

function getArtistNames(
    media: TPlayableMedia,
    substractArtists: string[]
): BaseArtistResponse[] {
    if (isSong(media) || isVideo(media)) {
        return media.artists.filter(
            (artist): boolean => !substractArtists.includes(artist.name)
        );
    }
    return [];
}

export function PlayableMedia({
    index,
    media: _media,
    substractArtists = [],
    showMediaIndex,
    showMediaImage,
    listPublicId,
}: {
    index: number;
    media: TPlayableMedia;
    allMedia?: TMedia[];
    substractArtists?: string[];
    showMediaIndex: boolean;
    showMediaImage: boolean;
    listPublicId?: string;
}): JSX.Element {
    const $media = useMedia(_media);
    const $vocabulary = useVocabulary();
    const $likedMedias = useStore(rockIt.mediaManager.likedMediaAtom);
    const isLiked = $likedMedias.includes($media.publicId);

    const artists = getArtistNames($media, substractArtists);

    const handleClick = useCallback((): void => {
        rockIt.webSocketManager.sendMediaClicked({
            mediaPublicId: $media.publicId,
        });
        if (isSong($media) && $media.downloaded !== true) {
            void rockIt.queueManager.playRecommendedMediaAsync($media);
        } else if (isDownloadable($media) && $media.downloaded !== true) {
            rockIt.downloaderManager.downloadMediaAsync(
                [$media.publicId],
                $media.name
            );
        } else if (listPublicId && !toggleCurrent($media.publicId)) {
            void rockIt.queueManager.playCollection(
                listPublicId,
                $media.publicId
            );
        }
    }, [$media, listPublicId]);

    const downloaded = !isDownloadable($media) || $media.downloaded === true;

    return (
        <MediaContextMenu
            media={$media}
            location={EMediaContextLocation.PLAYLIST}
            listPublicId={listPublicId}
        >
            <div
                className="play-target group flex min-w-0 cursor-pointer flex-row items-center gap-1.5"
                onClick={handleClick}
            >
                {showMediaIndex && (
                    <p className="text-muted-foreground h-fit w-6 pr-1 text-right">
                        {index + 1}
                    </p>
                )}
                {showMediaImage && (
                    <PlaybackArt
                        chip
                        id={$media.publicId}
                        disabled={!downloaded || !listPublicId}
                    >
                        <Image
                            className="h-12 w-auto rounded select-none"
                            src={$media.imageUrl}
                            alt={$media.name}
                            width={50}
                            height={50}
                        />
                    </PlaybackArt>
                )}
                <div className={`relative flex w-full min-w-0 flex-col`}>
                    <div className="flex min-w-0 items-center gap-1.5">
                        <DownloadStatusIcon publicId={$media.publicId} />
                        <OfflineIndicator
                            publicId={$media.publicId}
                            className="h-5 w-5"
                        />
                        <p
                            className={`text-md truncate font-semibold ${!downloaded && "text-muted-foreground group-hover:text-foreground-strong transition-colors duration-300"}`}
                        >
                            {$media.name}
                        </p>
                    </div>
                    <div className="flex min-w-0 flex-row items-center gap-1">
                        <ProviderTag
                            name={$media.provider}
                            className={`${!downloaded && "opacity-65"}`}
                        />
                        {artists.length > 0 && (
                            <div className="min-w-0 overflow-hidden">
                                <Artists
                                    artists={artists}
                                    linkable={false}
                                    className={`${!downloaded && "text-muted-foreground group-hover:text-foreground-strong transition-colors duration-300"}`}
                                />
                            </div>
                        )}
                    </div>
                    {!downloaded && (
                        <p className="border-foreground-strong bg-backdrop text-foreground-strong absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 rounded-md border px-2 py-1 text-sm font-semibold group-hover:block">
                            {isSong($media)
                                ? $vocabulary.DOWNLOAD_AND_PLAY
                                : $vocabulary.CLICK_TO_DOWNLOAD}
                        </p>
                    )}
                </div>
                <div
                    className={`${isLiked ? "" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"} transition-all duration-200`}
                >
                    <LikeButton mediaPublicId={$media.publicId} />
                </div>
                <div>{getTime(getMediaDuration($media) ?? 0)}</div>
            </div>
        </MediaContextMenu>
    );
}
