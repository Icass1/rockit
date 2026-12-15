"use client";

import { useEffect, useState, type FormEvent, type JSX } from "react";
import Link from "next/link";
import type { SyncCollectionRow, SyncMediaRow } from "@/dto";
import { useStore } from "@nanostores/react";
import { useSyncClient, useSyncQuery } from "@/hooks/useSync";
import { SYNC_TABLES } from "@/lib/sync/rockitSync";
import { Artwork } from "@/components/Artwork";
import { TextInput } from "@/components/TextInput";
import { TrackRow } from "@/components/TrackRow";

type Entry =
    | { kind: "media"; key: string; row: SyncMediaRow }
    | { kind: "collection"; key: string; row: SyncCollectionRow }
    | { kind: "missing"; key: string };

export function CollectionClient({
    publicId,
    kind,
}: {
    publicId: string;
    kind: "album" | "playlist";
}): JSX.Element {
    const client = useSyncClient();
    const status = useStore(client.status);
    const { collection, entries } = useSyncQuery(
        [SYNC_TABLES.collections, SYNC_TABLES.media],
        (store) => {
            const collection = store.get<SyncCollectionRow>(
                SYNC_TABLES.collections,
                publicId
            );
            const entries: Entry[] = (collection?.entries ?? []).map(
                (entry, i) => {
                    const key = `${i}:${entry.publicId}`;
                    const media = store.get<SyncMediaRow>(
                        SYNC_TABLES.media,
                        entry.publicId
                    );
                    if (media) return { kind: "media", key, row: media };
                    const nested = store.get<SyncCollectionRow>(
                        SYNC_TABLES.collections,
                        entry.publicId
                    );
                    if (nested) return { kind: "collection", key, row: nested };
                    return { kind: "missing", key };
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
                    {summary.type === "playlist" ? (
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
                </div>
            </header>
            <ol>
                {entries.map((entry, index) => {
                    if (entry.kind === "media")
                        return (
                            <TrackRow
                                key={entry.key}
                                row={entry.row}
                                index={index + 1}
                            />
                        );
                    if (entry.kind === "collection")
                        return (
                            <li key={entry.key} className="px-2 py-1.5">
                                <Link
                                    href={`/${entry.row.summary.type}/${entry.row.publicId}`}
                                    className="text-sm text-pink-400 hover:underline focus-visible:underline focus-visible:outline-none"
                                >
                                    {entry.row.summary.name} (
                                    {entry.row.summary.type})
                                </Link>
                            </li>
                        );
                    return (
                        <li key={entry.key} className="px-2 py-1.5" aria-hidden>
                            <div className="skeleton h-10 w-full" />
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
