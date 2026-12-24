"use client";

import { useEffect, useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";
import { listOfflineSongRecords } from "@/lib/offline/db";
import { offlineStatusMap } from "@/lib/offline/store";

const NONE: ReadonlySet<string> = new Set();

/**
 * The library media that is available offline, entirely from local IndexedDB
 * data — no network calls, so it works on airplane mode.
 *
 * Songs and videos are matched against `offlineStatusMap` directly. Albums and
 * playlists are matched per the parent references recorded at save time, so only
 * those saved offline along with a known parent will show up.
 *
 * The IndexedDB read is lazy: it only runs once something is downloaded, and is
 * refreshed whenever the offline status map changes, so visits to a library with
 * nothing offline pay no cost.
 */
export function useOfflineLibrary(
    library: TFilteredLibrary
): ReadonlySet<string> {
    const $status = useStore(offlineStatusMap);
    const enabled = Object.values($status).includes("downloaded");
    const [parentIds, setParentIds] = useState(NONE);

    useEffect((): (() => void) | undefined => {
        if (!enabled) return;

        let cancelled = false;
        listOfflineSongRecords()
            .then((records): void => {
                if (cancelled) return;
                setParentIds(
                    new Set(
                        records.flatMap((record) => [
                            ...(record.parentAlbumIds ?? []),
                            ...(record.parentPlaylistIds ?? []),
                        ])
                    )
                );
            })
            .catch(() => {});

        return (): void => {
            cancelled = true;
        };
    }, [enabled, $status]);

    return useMemo(() => {
        if (!enabled) return NONE;
        const medias = [...library.songs, ...library.videos].filter(
            (media) => $status[media.publicId] === "downloaded"
        );
        const collections = [...library.albums, ...library.playlists].filter(
            (media) => parentIds.has(media.publicId)
        );
        return new Set(
            [...medias, ...collections].map((media) => media.publicId)
        );
    }, [enabled, $status, parentIds, library]);
}
