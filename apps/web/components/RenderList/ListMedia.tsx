"use client";

import { useCallback, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import { EMediaContextLocation } from "@rockit/shared";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getMediaArtists, TListMedia, TMedia } from "@/models/types/media";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import Artists from "@/components/Artists/Artists";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

export function ListMedia({
    media: _media,
    listPublicId,
    expansionPlaylistPublicId,
    expanded = false,
    onToggle,
    cycle = false,
}: {
    media: TListMedia;
    allMedia?: TMedia[];
    substractArtists?: string[];
    listPublicId?: string;
    expansionPlaylistPublicId?: string;
    expanded?: boolean;
    onToggle?: () => void;
    cycle?: boolean;
}): JSX.Element {
    const $media = useMedia(_media);
    const handleToggle = useCallback((): void => {
        if (cycle) return;
        onToggle?.();
        if (listPublicId) {
            rockIt.webSocketManager.sendMediaExpanded({
                mediaPublicId: $media.publicId,
                playlistPublicId: expansionPlaylistPublicId ?? listPublicId,
                expanded: !expanded,
            });
        }
    }, [
        cycle,
        onToggle,
        listPublicId,
        expansionPlaylistPublicId,
        $media.publicId,
        expanded,
    ]);

    return (
        <div className="flex flex-col rounded-[0.67rem]">
            <MediaContextMenu
                media={$media}
                location={EMediaContextLocation.PLAYLIST}
                listPublicId={listPublicId}
            >
                <div className="play-target bg-secondary flex h-fit w-full items-center gap-2 rounded-[0.6rem] p-1.5 text-left">
                    <Link href={$media.url} className="shrink-0">
                        <Image
                            src={$media.imageUrl}
                            alt={$media.name}
                            width={100}
                            height={100}
                            className="h-12 w-12 rounded object-cover select-none"
                        />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col">
                        <Link
                            prefetch={false}
                            href={$media.url}
                            onClick={() =>
                                rockIt.webSocketManager.sendMediaClicked({
                                    mediaPublicId: $media.publicId,
                                })
                            }
                            className="flex w-fit min-w-0 flex-1 flex-col select-none [-webkit-touch-callout:none] hover:underline"
                        >
                            <p className="text-foreground-strong w-fit truncate font-medium">
                                {$media.name}
                            </p>
                            <Artists
                                linkable={false}
                                className="w-fit text-left"
                                artists={getMediaArtists($media)}
                            />
                        </Link>
                    </div>
                    <CollectionPlay
                        chip
                        id={$media.publicId}
                        name={$media.name}
                    />
                    <button
                        type="button"
                        onClick={handleToggle}
                        aria-expanded={expanded}
                        aria-label={$media.name}
                        disabled={cycle}
                        className="shrink-0 cursor-pointer"
                    >
                        {expanded ? (
                            <ChevronDown
                                size={16}
                                className="text-muted-foreground mr-1"
                            />
                        ) : (
                            <ChevronRight
                                size={16}
                                className="text-muted-foreground mr-1"
                            />
                        )}
                    </button>
                </div>
            </MediaContextMenu>
        </div>
    );
}
