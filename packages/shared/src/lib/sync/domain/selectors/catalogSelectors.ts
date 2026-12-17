import type {
    BaseAlbumWithoutSongsResponse,
    BaseArtistResponse,
    SyncAlbumRow,
    SyncMediaRow,
} from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import type { SyncPlayable } from "@/models/types/syncCatalog";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";

type StoredMedia = SyncMediaRow["media"];

/**
 * A rebuilt value and the rows it was rebuilt from. ``artistRows`` lines up
 * with the stored ids (``undefined`` for an artist not on the device), so a
 * read can check them without building anything.
 */
interface Built<T> {
    album: BaseAlbumWithoutSongsResponse | null;
    artistRows: readonly (BaseArtistResponse | undefined)[];
    value: T;
    /** The ``albums`` and ``artists`` tables when last checked (see ``CatalogVersion``). */
    checked: CatalogVersion;
}

/**
 * The ``albums`` and ``artists`` tables as ``reader.list`` returns them. The
 * store hands out the same arrays until a table changes, so comparing them
 * tells whether any catalog row changed. Listing makes the query depend on
 * both tables, which covers every album and artist row it skips reading.
 */
interface CatalogVersion {
    albums: readonly unknown[];
    artists: readonly unknown[];
}

let lastVersion: CatalogVersion | null = null;

/** The current version, one shared object until a catalog table changes. */
function catalogVersion(reader: SyncReader): CatalogVersion {
    const albums = reader.list(SYNC_TABLES.albums);
    const artists = reader.list(SYNC_TABLES.artists);
    if (lastVersion?.albums !== albums || lastVersion.artists !== artists)
        lastVersion = { albums, artists };
    return lastVersion;
}

function unchangedSince(reader: SyncReader, checked: CatalogVersion): boolean {
    return (
        reader.list(SYNC_TABLES.albums) === checked.albums &&
        reader.list(SYNC_TABLES.artists) === checked.artists
    );
}

// Rebuilt values are kept per stored row. While that row and the rows it
// points at are the same objects, a query gets the same value back, so a
// re-render compares by identity and an album keeps one object for all its
// songs. A changed row is a new object, so it misses and is rebuilt.
//
// A library of 50,000 songs runs this for every song on every read, so the
// common case costs two table lookups: while no album or artist row changed
// at all, the value stands. After one did, each value is checked once against
// its own rows, without allocating, and kept when they are the same.
const builtAlbums = new WeakMap<
    SyncAlbumRow,
    Built<BaseAlbumWithoutSongsResponse>
>();
const builtMedia = new WeakMap<StoredMedia, Built<SyncPlayable>>();

/** What a song without an album (a single upload) shows, as the API sends it. */
const NO_ALBUM: BaseAlbumWithoutSongsResponse = Object.freeze({
    type: "album",
    genre: null,
    provider: "",
    publicId: "",
    url: "",
    providerUrl: "",
    name: "",
    artists: [],
    releaseDate: "",
    imageUrl: "",
    dominantColor: "",
    undownloadedCount: 0,
});

/** Whether the artists rows of ``publicIds`` are still ``rows``; reads each one. */
function sameArtists(
    reader: SyncReader,
    publicIds: readonly string[],
    rows: readonly (BaseArtistResponse | undefined)[]
): boolean {
    if (publicIds.length !== rows.length) return false;
    let same = true;
    // Every row is read even after a difference, so the query depends on all.
    for (let index = 0; index < publicIds.length; index++) {
        if (reader.get(SYNC_TABLES.artists, publicIds[index]) !== rows[index])
            same = false;
    }
    return same;
}

/** The artists rows of ``publicIds``, aligned with them, and those on the device. */
function readArtists(
    reader: SyncReader,
    publicIds: readonly string[]
): {
    rows: (BaseArtistResponse | undefined)[];
    artists: BaseArtistResponse[];
} {
    const rows: (BaseArtistResponse | undefined)[] = [];
    const artists: BaseArtistResponse[] = [];
    for (const publicId of publicIds) {
        const row = reader.get<BaseArtistResponse>(
            SYNC_TABLES.artists,
            publicId
        );
        rows.push(row);
        if (row) artists.push(row);
    }
    return { rows, artists };
}

function albumOf(
    reader: SyncReader,
    row: SyncAlbumRow
): BaseAlbumWithoutSongsResponse {
    const cached = builtAlbums.get(row);
    if (cached) {
        if (unchangedSince(reader, cached.checked)) return cached.value;
        if (sameArtists(reader, row.artistPublicIds, cached.artistRows)) {
            cached.checked = catalogVersion(reader);
            return cached.value;
        }
    }
    const { rows: artistRows, artists } = readArtists(
        reader,
        row.artistPublicIds
    );
    const value: BaseAlbumWithoutSongsResponse = {
        type: row.type,
        genre: row.genre,
        provider: row.provider,
        publicId: row.publicId,
        url: row.url,
        providerUrl: row.providerUrl,
        name: row.name,
        artists,
        releaseDate: row.releaseDate,
        imageUrl: row.imageUrl,
        dominantColor: row.dominantColor,
        undownloadedCount: row.undownloadedCount,
    };
    builtAlbums.set(row, {
        album: null,
        artistRows,
        value,
        checked: catalogVersion(reader),
    });
    return value;
}

/**
 * The album of synced songs with its artists, or ``null`` while the device
 * does not hold it. Reads the album's row and its artists' rows.
 */
export function selectAlbum(
    reader: SyncReader,
    publicId: string
): BaseAlbumWithoutSongsResponse | null {
    const row = reader.get<SyncAlbumRow>(SYNC_TABLES.albums, publicId);
    return row ? albumOf(reader, row) : null;
}

/**
 * A stored song, video or station rebuilt with its album and artists, or
 * ``null`` while its album row has not arrived. Reads the rows it points at,
 * so an album or artist rename re-runs the query.
 */
export function playableOf(
    reader: SyncReader,
    media: StoredMedia
): SyncPlayable | null {
    if (media.type === "station") return media;
    const cached = builtMedia.get(media);
    if (cached && unchangedSince(reader, cached.checked)) return cached.value;
    let album: BaseAlbumWithoutSongsResponse | null = null;
    if (media.type === "song") {
        album = NO_ALBUM;
        if (media.albumPublicId !== null) {
            const found = selectAlbum(reader, media.albumPublicId);
            if (!found) return null;
            album = found;
        }
    }
    if (
        cached &&
        cached.album === album &&
        sameArtists(reader, media.artistPublicIds, cached.artistRows)
    ) {
        cached.checked = catalogVersion(reader);
        return cached.value;
    }
    const { rows: artistRows, artists } = readArtists(
        reader,
        media.artistPublicIds
    );
    const value: SyncPlayable =
        media.type === "video"
            ? {
                  type: media.type,
                  genre: media.genre,
                  provider: media.provider,
                  publicId: media.publicId,
                  providerUrl: media.providerUrl,
                  name: media.name,
                  videoUrl: media.videoUrl,
                  audioUrl: media.audioUrl,
                  imageUrl: media.imageUrl,
                  dominantColor: media.dominantColor,
                  duration_ms: media.duration_ms,
                  artists,
                  downloaded: media.downloaded,
                  loudness: media.loudness,
              }
            : {
                  type: media.type,
                  explicit: media.explicit,
                  explicitSource: media.explicitSource,
                  genre: media.genre,
                  provider: media.provider,
                  publicId: media.publicId,
                  providerUrl: media.providerUrl,
                  name: media.name,
                  artists,
                  audioUrl: media.audioUrl,
                  downloaded: media.downloaded,
                  imageUrl: media.imageUrl,
                  dominantColor: media.dominantColor,
                  duration_ms: media.duration_ms,
                  discNumber: media.discNumber,
                  trackNumber: media.trackNumber,
                  loudness: media.loudness,
                  album: album ?? NO_ALBUM,
              };
    builtMedia.set(media, {
        album,
        artistRows,
        value,
        checked: catalogVersion(reader),
    });
    return value;
}

/**
 * A synced song, video or station as the UI and the player take it, or
 * ``null`` while the device does not hold it (or its album) yet.
 */
export function selectPlayable(
    reader: SyncReader,
    publicId: string
): SyncPlayable | null {
    const row = reader.get<SyncMediaRow>(SYNC_TABLES.media, publicId);
    return row ? playableOf(reader, row.media) : null;
}
