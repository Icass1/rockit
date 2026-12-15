"use client";

import type { JSX } from "react";
import Link from "next/link";
import type { SyncCollectionRow, SyncLibraryRow, SyncMediaRow } from "@/dto";
import { useSyncQuery } from "@/hooks/useSync";
import { SYNC_TABLES } from "@/lib/sync/rockitSync";
import { Artwork } from "@/components/Artwork";
import { TrackRow } from "@/components/TrackRow";

export function LibraryClient(): JSX.Element {
    const { collections, songs } = useSyncQuery(
        [SYNC_TABLES.library, SYNC_TABLES.collections, SYNC_TABLES.media],
        (store) => {
            const library = [
                ...store.list<SyncLibraryRow>(SYNC_TABLES.library),
            ].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
            const collections: SyncCollectionRow[] = [];
            const songs: SyncMediaRow[] = [];
            for (const item of library) {
                const collection = store.get<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    item.publicId
                );
                if (collection) {
                    collections.push(collection);
                    continue;
                }
                const media = store.get<SyncMediaRow>(
                    SYNC_TABLES.media,
                    item.publicId
                );
                if (media) songs.push(media);
            }
            return { collections, songs };
        },
        []
    );

    return (
        <main className="flex flex-col gap-8">
            <section
                aria-labelledby="collections-heading"
                className="flex flex-col gap-3"
            >
                <h1 id="collections-heading" className="text-2xl font-semibold">
                    Library
                </h1>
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
            {songs.length > 0 && (
                <section
                    aria-labelledby="songs-heading"
                    className="flex flex-col gap-2"
                >
                    <h2 id="songs-heading" className="text-lg font-semibold">
                        Songs
                    </h2>
                    <ol>
                        {songs.map((row, index) => (
                            <TrackRow
                                key={row.publicId}
                                row={row}
                                index={index + 1}
                            />
                        ))}
                    </ol>
                </section>
            )}
        </main>
    );
}
