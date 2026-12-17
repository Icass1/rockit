import * as dto from "../../../packages/shared/src/dto/index";
import { SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/tables/syncTableNames";
import type { SyncPlayable } from "../../../packages/shared/src/models/types/syncCatalog";

/**
 * A song, video or station whole, as specs write it and the UI reads it. The
 * fixture's ``/sync/v1`` splits it into the rows the backend sends.
 */
export interface FixtureMediaRow {
    publicId: string;
    media: SyncPlayable;
}

/** Validates a whole media by its type, as the API responses do. */
export const FixtureMediaRowSchema = {
    parse(value: unknown): FixtureMediaRow {
        const row = value as { publicId?: unknown; media?: { type?: unknown } };
        if (typeof row?.publicId !== "string")
            throw new Error("media row without a publicId");
        const type = row.media?.type;
        const media =
            type === "video"
                ? dto.BaseVideoResponseSchema.parse(row.media)
                : type === "station"
                  ? dto.BaseStationResponseSchema.parse(row.media)
                  : dto.BaseSongWithAlbumResponseSchema.parse(row.media);
        return { publicId: row.publicId, media };
    },
    safeParse(value: unknown): { success: boolean } {
        try {
            this.parse(value);
            return { success: true };
        } catch {
            return { success: false };
        }
    },
};

export interface FixtureRowOp {
    table: string;
    key: string;
    value: unknown;
}

function artistRows(
    artists: readonly dto.BaseArtistResponse[],
    ops: FixtureRowOp[]
): string[] {
    for (const artist of artists)
        ops.push({
            table: SYNC_TABLES.artists,
            key: artist.publicId,
            value: artist,
        });
    return artists.map((artist) => artist.publicId);
}

/**
 * The rows the backend's media source sends for a media: its artists, its
 * album and the ``media`` row naming them by id (``split_playable``).
 */
export function syncRowsOfPlayable(media: SyncPlayable): FixtureRowOp[] {
    const ops: FixtureRowOp[] = [];
    let value: unknown = media;
    if (media.type === "video") {
        const { artists, ...fields } = media;
        value = { ...fields, artistPublicIds: artistRows(artists, ops) };
    } else if (media.type === "song") {
        const { artists, album, ...fields } = media;
        let albumPublicId: string | null = null;
        if (album.publicId) {
            const { artists: albumArtists, ...albumFields } = album;
            albumPublicId = album.publicId;
            ops.push({
                table: SYNC_TABLES.albums,
                key: album.publicId,
                value: dto.SyncAlbumRowSchema.parse({
                    ...albumFields,
                    artistPublicIds: artistRows(albumArtists, ops),
                }),
            });
        }
        value = {
            ...fields,
            albumPublicId,
            artistPublicIds: artistRows(artists, ops),
        };
    }
    ops.push({
        table: SYNC_TABLES.media,
        key: media.publicId,
        value: dto.SyncMediaRowSchema.parse({
            publicId: media.publicId,
            media: value,
        }),
    });
    return ops;
}
