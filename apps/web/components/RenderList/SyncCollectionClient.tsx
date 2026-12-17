"use client";

import { useContext, useEffect, useMemo, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { EMediaType, isSong, SyncCollectionPager } from "@rockit/shared";
import {
    SyncClientContext,
    useCollection,
    useSyncClient,
    useSyncStatus,
} from "@rockit/ui/headless/sync";
import { rockIt } from "@/lib/rockit/rockIt";
import DropOverlay from "@/components/DropOverlay/DropOverlay";
import PlaylistRecommendations from "@/components/Playlist/PlaylistRecommendations";
import { useSession } from "@/components/providers/SessionProvider";
import SongSeededRecommendations from "@/components/Recommendations/SongSeededRecommendations";
import RenderList from "@/components/RenderList/RenderList";

type CollectionType = EMediaType.Album | EMediaType.Playlist;

/** Shown until the device holds the collection. */
export function SyncCollectionPlaceholder(): JSX.Element {
    return (
        <div
            aria-busy="true"
            className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 md:grid-cols-[1fr_2fr] md:gap-20 md:px-8"
        >
            <div className="flex flex-col items-center gap-3" aria-hidden>
                <div className="skeleton aspect-square w-full max-w-64 rounded-lg md:max-w-none" />
                <div className="skeleton h-8 w-2/3 rounded-md" />
                <div className="skeleton h-5 w-1/3 rounded-md" />
            </div>
            <div className="flex flex-col gap-2 py-4 md:py-16" aria-hidden>
                {Array.from({ length: 8 }, (_, index) => (
                    <div
                        key={index}
                        className="skeleton h-12 w-full rounded-md"
                    />
                ))}
            </div>
        </div>
    );
}

function SyncedCollection({
    publicId,
    type,
}: {
    publicId: string;
    type: CollectionType;
}): JSX.Element {
    const client = useSyncClient();
    const session = useSession();
    const collection = useCollection(publicId);
    const pager = useMemo(
        () => new SyncCollectionPager(publicId, client),
        [client, publicId]
    );
    const state = useStore(pager.state);
    useEffect(() => {
        pager.start();
        return () => pager.dispose();
    }, [pager]);

    const summary = collection?.summary;
    if (!summary || summary.type !== type) return <SyncCollectionPlaceholder />;

    const isAlbum = summary.type === "album";
    const seedSongPublicId = isAlbum
        ? collection.media.find(isSong)?.publicId
        : undefined;
    const handleLinkDrop = (url: string): void => {
        if (!isAlbum)
            void rockIt.playlistManager.addUrlToPlaylistAsync(url, publicId);
    };

    return (
        <>
            <DropOverlay
                enabled={!!session && !isAlbum}
                onDropLink={handleLinkDrop}
            />
            <RenderList
                title={summary.name}
                artists={isAlbum ? summary.artists : [summary.owner]}
                image={summary.imageUrl}
                media={state.media}
                listMedia={summary}
                showMediaIndex={isAlbum}
                showMediaImage={!isAlbum}
                listPublicId={publicId}
                pager={pager}
                total={state.total}
                offset={state.offset}
            />
            {seedSongPublicId && (
                <SongSeededRecommendations
                    seedSongPublicId={seedSongPublicId}
                />
            )}
            {!isAlbum && session && (
                <PlaylistRecommendations publicId={publicId} />
            )}
        </>
    );
}

function SyncCollectionWhenReady(props: {
    publicId: string;
    type: CollectionType;
}): JSX.Element {
    const { hasData } = useSyncStatus();
    return hasData ? (
        <SyncedCollection {...props} />
    ) : (
        <SyncCollectionPlaceholder />
    );
}

/**
 * An album or playlist page, read from the synced copy on this device. The
 * server and the first client render show the placeholder; the collection
 * replaces it once the sync client has read its storage. One outside the
 * user's library is fetched through a subscription the first time.
 */
export default function SyncCollectionClient(props: {
    publicId: string;
    type: CollectionType;
}): JSX.Element {
    const client = useContext(SyncClientContext);
    return client ? (
        <SyncCollectionWhenReady {...props} />
    ) : (
        <SyncCollectionPlaceholder />
    );
}
