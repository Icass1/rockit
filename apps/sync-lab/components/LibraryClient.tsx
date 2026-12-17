"use client";

import { useDeferredValue, useState, type FormEvent, type JSX } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SyncCollectionRow, SyncLibraryRow } from "@/dto";
import { useSyncClient, useSyncQuery } from "@rockit/ui/headless/sync";
import type { SyncPlayable } from "@/models/types/syncCatalog";
import type { SyncPlaylistCreateMutationArgs } from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import {
    collectionMatchesSearch,
    mediaMatchesSearch,
    syncSearchTerms,
} from "@/lib/sync/domain/selectors/librarySearch";
import { createSyncPublicId } from "@/lib/sync/domain/syncPublicId";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { AddToPlaylist } from "@/components/AddToPlaylist";
import { Artwork } from "@/components/Artwork";
import { TextInput } from "@/components/TextInput";
import { TrackRow } from "@/components/TrackRow";

export function LibraryClient(): JSX.Element {
    const [query, setQuery] = useState("");
    // Typing stays responsive on large libraries; the list catches up.
    const deferredQuery = useDeferredValue(query);
    const { collections, songs, total } = useSyncQuery(
        (store) => {
            const terms = syncSearchTerms(deferredQuery);
            const library = [
                ...store.list<SyncLibraryRow>(SYNC_TABLES.library),
            ].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
            const collections: SyncCollectionRow[] = [];
            const songs: SyncPlayable[] = [];
            for (const item of library) {
                const collection = store.get<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    item.publicId
                );
                if (collection) {
                    if (collectionMatchesSearch(collection, terms))
                        collections.push(collection);
                    continue;
                }
                const media = selectPlayable(store, item.publicId);
                if (media && mediaMatchesSearch(media, terms))
                    songs.push(media);
            }
            return { collections, songs, total: library.length };
        },
        [deferredQuery]
    );

    const searching = deferredQuery.trim().length > 0;
    const noResults = searching && collections.length + songs.length === 0;

    return (
        <main className="flex flex-col gap-8">
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-semibold">Library</h1>
                    <NewPlaylist />
                </div>
                <search>
                    <label htmlFor="library-search" className="sr-only">
                        Search your library
                    </label>
                    <TextInput
                        id="library-search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                        placeholder={`Search ${total} items by name, artist or album`}
                        autoComplete="off"
                        spellCheck={false}
                    />
                </search>
                {searching && (
                    <p className="text-sm text-neutral-500" aria-live="polite">
                        {noResults
                            ? `Nothing in your library matches “${deferredQuery.trim()}”.`
                            : `${collections.length + songs.length} results`}
                    </p>
                )}
            </div>
            {(!searching || collections.length > 0) && (
                <section
                    aria-labelledby="collections-heading"
                    className="flex flex-col gap-3"
                >
                    <h2
                        id="collections-heading"
                        className="text-lg font-semibold"
                    >
                        Albums and playlists
                    </h2>
                    {collections.length === 0 && (
                        <p className="text-neutral-500">
                            No albums or playlists yet.
                        </p>
                    )}
                    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
                        {collections.map((row) => (
                            <li key={row.publicId}>
                                <Link
                                    href={`/${row.summary.type}/${row.publicId}`}
                                    className="group flex flex-col gap-2 rounded-md focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
                                >
                                    <Artwork src={row.summary.imageUrl} />
                                    <span className="truncate text-sm font-medium group-hover:text-pink-400">
                                        {row.summary.name}
                                    </span>
                                    <span className="truncate text-xs text-neutral-500">
                                        {row.summary.type === "album"
                                            ? row.summary.artists
                                                  .map((a) => a.name)
                                                  .join(", ")
                                            : `Playlist · ${row.summary.owner.name}`}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {songs.length > 0 && (
                <section
                    aria-labelledby="songs-heading"
                    className="flex flex-col gap-2"
                >
                    <h2 id="songs-heading" className="text-lg font-semibold">
                        Songs
                    </h2>
                    <ol>
                        {songs.map((media, index) => (
                            <TrackRow
                                key={media.publicId}
                                media={media}
                                index={index + 1}
                                actions={
                                    <AddToPlaylist
                                        mediaPublicId={media.publicId}
                                        label={media.name}
                                    />
                                }
                            />
                        ))}
                    </ol>
                </section>
            )}
        </main>
    );
}

function NewPlaylist(): JSX.Element {
    const client = useSyncClient();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");

    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) return;
        // The id is made here so the new page opens at once, before the server answers.
        const publicId = createSyncPublicId();
        client.mutate<SyncPlaylistCreateMutationArgs>(
            SYNC_MUTATIONS.playlistCreate,
            { publicId, name: trimmed, at: new Date().toISOString() }
        );
        setOpen(false);
        setName("");
        router.push(`/playlist/${publicId}`);
    }

    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="rounded-md bg-pink-600 px-3 py-1.5 text-sm font-medium hover:bg-pink-500 focus-visible:ring-2 focus-visible:ring-pink-300 focus-visible:outline-none"
            >
                New playlist
            </button>
        );
    }
    return (
        <form onSubmit={submit} className="flex items-center gap-2">
            <label htmlFor="new-playlist-name" className="sr-only">
                New playlist name
            </label>
            <TextInput
                id="new-playlist-name"
                autoFocus
                value={name}
                maxLength={200}
                placeholder="Playlist name"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            />
            <button
                type="submit"
                disabled={!name.trim()}
                className="rounded-md bg-pink-600 px-3 py-2 text-sm font-medium hover:bg-pink-500 focus-visible:ring-2 focus-visible:ring-pink-300 focus-visible:outline-none disabled:opacity-50"
            >
                Create
            </button>
            <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:outline-none"
            >
                Cancel
            </button>
        </form>
    );
}
