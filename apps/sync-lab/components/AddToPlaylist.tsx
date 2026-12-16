"use client";

import { useId, useRef, type JSX } from "react";
import type { SyncCollectionRow, SyncLibraryRow } from "@/dto";
import {
    useSyncClient,
    useSyncQuery,
    useViewer,
} from "@rockit/ui/headless/sync";
import type {
    SyncPlaylistAddMediaMutationArgs,
    SyncPlaylistRemoveMediaMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { canEditSyncPlaylist } from "@/lib/sync/domain/selectors/playlistSelectors";
import {
    SYNC_INDEXES,
    SYNC_TABLES,
} from "@/lib/sync/domain/tables/syncTableNames";
import { Artwork } from "@/components/Artwork";

/** A button that opens the playlists the viewer can edit and toggles the media in each. */
export function AddToPlaylist({
    mediaPublicId,
    label,
}: {
    mediaPublicId: string;
    label: string;
}): JSX.Element {
    const client = useSyncClient();
    const viewer = useViewer();
    const popoverId = useId();
    const popover = useRef<HTMLDivElement>(null);
    const playlists = useSyncQuery(
        (store) => {
            const holding = new Set(
                store.index(SYNC_INDEXES.collectionsByEntry, mediaPublicId)
            );
            return store
                .index(SYNC_INDEXES.libraryByType, "playlist")
                .flatMap((key) => {
                    const item = store.get<SyncLibraryRow>(
                        SYNC_TABLES.library,
                        key
                    );
                    return item ? [item] : [];
                })
                .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
                .flatMap((item) => {
                    const row = store.get<SyncCollectionRow>(
                        SYNC_TABLES.collections,
                        item.publicId
                    );
                    if (
                        !row ||
                        row.publicId === mediaPublicId ||
                        !canEditSyncPlaylist(row, viewer.publicId)
                    )
                        return [];
                    return [{ row, contains: holding.has(row.publicId) }];
                });
        },
        [mediaPublicId, viewer.publicId]
    );

    function toggle(playlistPublicId: string, contains: boolean): void {
        if (contains) {
            client.mutate<SyncPlaylistRemoveMediaMutationArgs>(
                SYNC_MUTATIONS.playlistRemoveMedia,
                { playlistPublicId, mediaPublicId }
            );
        } else {
            client.mutate<SyncPlaylistAddMediaMutationArgs>(
                SYNC_MUTATIONS.playlistAddMedia,
                {
                    playlistPublicId,
                    mediaPublicId,
                    at: new Date().toISOString(),
                }
            );
        }
        popover.current?.hidePopover();
    }

    return (
        <>
            <button
                type="button"
                popoverTarget={popoverId}
                aria-label={`Add ${label} to a playlist`}
                className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
            >
                + Playlist
            </button>
            <div
                ref={popover}
                id={popoverId}
                popover="auto"
                className="m-auto w-[min(22rem,90vw)] rounded-xl border border-neutral-700 bg-neutral-900 p-3 text-neutral-100 shadow-2xl backdrop:bg-black/50"
            >
                <p className="truncate px-1 pb-2 text-sm font-semibold">
                    Add “{label}” to…
                </p>
                {playlists.length === 0 ? (
                    <p className="px-1 py-2 text-sm text-neutral-500">
                        You have no playlists you can edit. Create one in your
                        library.
                    </p>
                ) : (
                    <ul className="flex max-h-80 flex-col overflow-y-auto">
                        {playlists.map(({ row, contains }) => (
                            <li key={row.publicId}>
                                <button
                                    type="button"
                                    aria-pressed={contains}
                                    onClick={() =>
                                        toggle(row.publicId, contains)
                                    }
                                    className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
                                >
                                    <Artwork
                                        src={row.summary.imageUrl}
                                        className="h-8 w-8 shrink-0"
                                    />
                                    <span className="min-w-0 flex-1 truncate">
                                        {row.summary.name}
                                    </span>
                                    <span
                                        className={`text-xs ${contains ? "text-pink-400" : "text-neutral-500"}`}
                                    >
                                        {contains ? "✓ Added" : "Add"}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </>
    );
}
