import type { MediaTypeName, SyncCollectionRow, SyncLibraryRow } from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import type {
    SyncLibraryEntry,
    SyncLibraryItems,
} from "@/models/interfaces/syncLibrary";
import type { SyncPlayable } from "@/models/types/syncCatalog";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import {
    SYNC_INDEXES,
    SYNC_TABLES,
} from "@/lib/sync/domain/tables/syncTableNames";

type CollectionSummary = SyncCollectionRow["summary"];
type Media = SyncPlayable;
type CollectionSummaryOf<K extends CollectionSummary["type"]> = Extract<
    CollectionSummary,
    { type: K }
>;

/**
 * Newest first; items saved together (an import) order by id. The server's
 * render and the device's copy must agree on the order, or the library would
 * rearrange itself when one replaces the other.
 */
export function newestFirst<T extends { publicId: string }>(
    entries: readonly SyncLibraryEntry<T>[]
): SyncLibraryEntry<T>[] {
    return entries
        .map((entry) => ({ entry, addedAt: Date.parse(entry.addedAt) }))
        .sort(
            (a, b) =>
                b.addedAt - a.addedAt ||
                (a.entry.item.publicId < b.entry.item.publicId ? -1 : 1)
        )
        .map(({ entry }) => entry);
}

/** Library rows of one type with the row each points at, skipping any not here yet. */
function entriesOf<T extends { publicId: string }>(
    reader: SyncReader,
    type: MediaTypeName,
    resolve: (publicId: string) => T | null
): SyncLibraryEntry<T>[] {
    const entries: SyncLibraryEntry<T>[] = [];
    for (const key of reader.index(SYNC_INDEXES.libraryByType, type)) {
        const row = reader.get<SyncLibraryRow>(SYNC_TABLES.library, key);
        const item = row ? resolve(key) : null;
        if (row && item) entries.push({ item, addedAt: row.addedAt });
    }
    return newestFirst(entries);
}

function collection<K extends CollectionSummary["type"]>(
    reader: SyncReader,
    type: K
): (publicId: string) => Extract<CollectionSummary, { type: K }> | null {
    return (publicId) => {
        const summary = reader.get<SyncCollectionRow>(
            SYNC_TABLES.collections,
            publicId
        )?.summary;
        return summary?.type === type
            ? (summary as Extract<CollectionSummary, { type: K }>)
            : null;
    };
}

function media<K extends Media["type"]>(
    reader: SyncReader,
    type: K
): (publicId: string) => Extract<Media, { type: K }> | null {
    return (publicId) => {
        const item = selectPlayable(reader, publicId);
        return item?.type === type
            ? (item as Extract<Media, { type: K }>)
            : null;
    };
}

/**
 * The user's library by kind, newest first. Reads the ``libraryByType`` index
 * and only the rows it lists, so a change elsewhere does not re-run it.
 */
export function selectLibraryItems(reader: SyncReader): SyncLibraryItems {
    return {
        albums: entriesOf(reader, "album", collection(reader, "album")),
        playlists: entriesOf(
            reader,
            "playlist",
            collection(reader, "playlist")
        ),
        songs: entriesOf(reader, "song", media(reader, "song")),
        videos: entriesOf(reader, "video", media(reader, "video")),
        stations: entriesOf(reader, "radio", media(reader, "station")),
    };
}

/**
 * The playlists in the user's library, newest first: the lists a song can be
 * added to. Reads only the library's playlist rows.
 */
export function selectLibraryPlaylists(
    reader: SyncReader
): CollectionSummaryOf<"playlist">[] {
    return entriesOf(reader, "playlist", collection(reader, "playlist")).map(
        (entry) => entry.item
    );
}
