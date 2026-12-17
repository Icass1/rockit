"use client";

import { useEffect, useState, type FormEvent, type JSX } from "react";
import Link from "next/link";
import type { SyncCollectionRow } from "@/dto";
import {
    useSyncClient,
    useSyncQuery,
    useSyncStatus,
    useViewer,
} from "@rockit/ui/headless/sync";
import type { SyncPlayable } from "@/models/types/syncCatalog";
import type { SyncPlaylistRemoveMediaMutationArgs } from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import { canEditSyncPlaylist } from "@/lib/sync/domain/selectors/playlistSelectors";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { AddToPlaylist } from "@/components/AddToPlaylist";
import { Artwork } from "@/components/Artwork";
import { TextInput } from "@/components/TextInput";
import { TrackRow } from "@/components/TrackRow";

type Entry =
    | { kind: "media"; key: string; publicId: string; media: SyncPlayable }
    | {
          kind: "collection";
          key: string;
          publicId: string;
          row: SyncCollectionRow;
      }
    | { kind: "missing"; key: string; publicId: string };

export function CollectionClient({
    publicId,
    kind,
}: {
    publicId: string;
    kind: "album" | "playlist";
}): JSX.Element {
    const client = useSyncClient();
    const viewer = useViewer();
    const status = useSyncStatus();
    const { collection, entries } = useSyncQuery(
        (store) => {
            const collection = store.get<SyncCollectionRow>(
                SYNC_TABLES.collections,
                publicId
            );
            const entries: Entry[] = (collection?.entries ?? []).map(
                (entry, i) => {
                    const key = `${i}:${entry.publicId}`;
                    const publicId = entry.publicId;
                    const media = selectPlayable(store, entry.publicId);
                    if (media) return { kind: "media", key, publicId, media };
                    const nested = store.get<SyncCollectionRow>(
                        SYNC_TABLES.collections,
                        entry.publicId
                    );
                    if (nested)
                        return {
                            kind: "collection",
                            key,
                            publicId,
                            row: nested,
                        };
                    return { kind: "missing", key, publicId };
                }
            );
            return { collection, entries };
        },
        [publicId]
    );

    // Not part of the library: ask the server to keep it on this device.
    const missing = collection === undefined;
    useEffect(() => {
        if (missing) client.subscribe([publicId]);
    }, [client, missing, publicId]);

    if (!collection) {
        return (
            <main className="flex flex-col gap-4" aria-busy>
                <div className="flex gap-4">
                    <div className="skeleton h-40 w-40" />
                    <div className="flex flex-1 flex-col gap-3 pt-6">
                        <div className="skeleton h-7 w-2/3" />
                        <div className="skeleton h-4 w-1/3" />
                    </div>
                </div>
                <p className="text-sm text-neutral-500">
                    {status.phase === "live"
                        ? `Loading this ${kind} from the server…`
                        : `This ${kind} is not on this device yet; it will load when you are online.`}
                </p>
            </main>
        );
    }

    const summary = collection.summary;
    const editable = canEditSyncPlaylist(collection, viewer.publicId);

    function remove(mediaPublicId: string): void {
        client.mutate<SyncPlaylistRemoveMediaMutationArgs>(
            SYNC_MUTATIONS.playlistRemoveMedia,
            { playlistPublicId: publicId, mediaPublicId }
        );
    }
    const subtitle =
        summary.type === "album"
            ? `${summary.artists.map((a) => a.name).join(", ")} · ${summary.releaseDate}`
            : `By ${summary.owner.name}`;

    return (
        <main className="flex flex-col gap-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end">
                <Artwork src={summary.imageUrl} className="w-40 shrink-0" />
                <div className="flex min-w-0 flex-col gap-2">
                    <span className="text-xs tracking-wide text-neutral-500 uppercase">
                        {summary.type}
                    </span>
                    {editable ? (
                        <PlaylistTitle
                            publicId={publicId}
                            name={summary.name}
                        />
                    ) : (
                        <h1 className="text-3xl font-bold break-words">
                            {summary.name}
                        </h1>
                    )}
                    <p className="text-sm text-neutral-400">
                        {subtitle} · {collection.entries.length} items
                    </p>
                    <div>
                        <AddToPlaylist
                            mediaPublicId={publicId}
                            label={summary.name}
                        />
                    </div>
                </div>
            </header>
            {collection.entries.length === 0 && (
                <p className="text-sm text-neutral-500">
                    {editable
                        ? "This playlist is empty. Add songs with “+ Playlist” in your library or on an album."
                        : "Nothing here yet."}
                </p>
            )}
            <ol>
                {entries.map((entry, index) => {
                    const removeButton = editable ? (
                        <RemoveButton
                            label={
                                entry.kind === "missing"
                                    ? "this item"
                                    : entry.kind === "media"
                                      ? entry.media.name
                                      : entry.row.summary.name
                            }
                            onRemove={() => remove(entry.publicId)}
                        />
                    ) : null;
                    if (entry.kind === "media")
                        return (
                            <TrackRow
                                key={entry.key}
                                media={entry.media}
                                index={index + 1}
                                actions={
                                    <>
                                        <AddToPlaylist
                                            mediaPublicId={entry.publicId}
                                            label={entry.media.name}
                                        />
                                        {removeButton}
                                    </>
                                }
                            />
                        );
                    if (entry.kind === "collection")
                        return (
                            <li
                                key={entry.key}
                                className="flex items-center justify-between gap-3 px-2 py-1.5"
                            >
                                <Link
                                    href={`/${entry.row.summary.type}/${entry.row.publicId}`}
                                    className="text-sm text-pink-400 hover:underline focus-visible:underline focus-visible:outline-none"
                                >
                                    {entry.row.summary.name} (
                                    {entry.row.summary.type})
                                </Link>
                                {removeButton}
                            </li>
                        );
                    return (
                        <li
                            key={entry.key}
                            className="flex items-center gap-3 px-2 py-1.5"
                        >
                            <div className="skeleton h-10 flex-1" aria-hidden />
                            {removeButton}
                        </li>
                    );
                })}
            </ol>
        </main>
    );
}

function PlaylistTitle({
    publicId,
    name,
}: {
    publicId: string;
    name: string;
}): JSX.Element {
    const client = useSyncClient();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(name);

    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        setEditing(false);
        // Shows at once; the server confirms it, or it is undone with a notice.
        if (draft !== name)
            client.mutate("playlist.rename", { publicId, name: draft });
    }

    if (!editing) {
        return (
            <div className="flex items-center gap-3">
                <h1 className="text-3xl font-bold break-words">{name}</h1>
                <button
                    type="button"
                    onClick={() => {
                        setDraft(name);
                        setEditing(true);
                    }}
                    className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
                >
                    Rename
                </button>
            </div>
        );
    }
    return (
        <form onSubmit={submit} className="flex items-center gap-2">
            <label htmlFor="playlist-name" className="sr-only">
                Playlist name
            </label>
            <TextInput
                id="playlist-name"
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
                className="text-lg"
            />
            <button
                type="submit"
                className="rounded-md bg-pink-600 px-3 py-2 text-sm font-medium hover:bg-pink-500 focus-visible:ring-2 focus-visible:ring-pink-300 focus-visible:outline-none"
            >
                Save
            </button>
        </form>
    );
}

function RemoveButton({
    label,
    onRemove,
}: {
    label: string;
    onRemove: () => void;
}): JSX.Element {
    return (
        <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label} from this playlist`}
            className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-red-950 hover:text-red-300 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:outline-none"
        >
            Remove
        </button>
    );
}
