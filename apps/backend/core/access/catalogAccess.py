"""Read basic media exclusively from the persistent core catalog."""

from datetime import datetime

from sqlalchemy import Integer, String, bindparam, text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.models.catalog import CatalogBatch
from core.utils.safeAsyncCall import safe_async
from result import Result


def visible_sql(alias: str = "m") -> str:
    """Apply core playlist permissions to every requested and related media row."""
    return f"""NOT EXISTS (
        SELECT 1 FROM core.playlist permission WHERE permission.id = {alias}.id
        AND NOT permission.is_public AND permission.owner_id IS DISTINCT FROM :user_id
        AND NOT EXISTS (SELECT 1 FROM core.playlist_contributor pc
            WHERE pc.playlist_id = permission.id AND pc.user_id = :user_id))"""


class CatalogAccess:
    @staticmethod
    @safe_async
    async def library_ids_async(
        session: AsyncSession, user_id: int
    ) -> Result[list[tuple[str, datetime]]]:
        """List saved identities and timestamps without expanding media."""
        rows = await session.execute(
            text("""SELECT m.public_id, l.date_added
            FROM core.user_library_media l JOIN core.media m ON m.id=l.media_id
            WHERE l.user_id=:user_id ORDER BY l.id"""),
            dict(user_id=user_id),
        )
        return Result[list[tuple[str, datetime]]].ok([(row[0], row[1]) for row in rows])

    @staticmethod
    @safe_async
    async def read_async(
        session: AsyncSession, public_ids: list[str], user_id: int = 0
    ) -> Result[CatalogBatch]:
        """Fetch requested summaries, their albums, credits and storage in fixed batches."""
        batch = CatalogBatch()
        if not public_ids:
            return Result[CatalogBatch].ok(batch)
        statement = text(f"""
            WITH requested AS (SELECT id FROM core.media WHERE public_id = ANY(:public_ids)),
            scope AS (SELECT id FROM requested UNION SELECT s.album_id FROM core.song s
                JOIN requested r ON r.id=s.id WHERE s.album_id IS NOT NULL)
            SELECT m.id, m.public_id, m.media_type_key, m.provider_id, m.reviewed_genre,
                m.is_explicit, m.explicit_source, p.name AS provider_name,
                summary.name, summary.provider_url,
                COALESCE(summary.image_id, album_summary.image_id) AS image_id,
                song.album_id, COALESCE(song.duration_ms, video.duration_ms) AS duration_ms,
                COALESCE(song.real_duration_ms, video.real_duration_ms) AS real_duration_ms,
                song.disc_number, song.track_number,
                COALESCE(song.storage_object_id, video.storage_object_id) AS storage_object_id,
                album.release_date, playlist.description, playlist.owner_id, playlist.owner_name,
                owner.public_id AS owner_public_id, owner.username AS owner_username,
                owner.image_id AS owner_image_id,
                station.stream_url, station.image_url AS station_image_url,
                station.homepage, station.bitrate, station.geo_lat, station.geo_long,
                country.name AS country, country.country_code, codec.name AS codec,
                (SELECT string_agg(tag.name, ', ' ORDER BY tag.name)
                    FROM core.station_tag_link link
                    JOIN core.station_tag tag ON tag.source_key=link.tag_key
                    WHERE link.station_id=m.id) AS tags,
                CASE WHEN m.media_type_key=2 THEN (SELECT count(*) FROM core.song s
                    WHERE s.album_id=m.id AND s.storage_object_id IS NULL)
                    ELSE 0 END AS undownloaded_count
            FROM scope JOIN core.media m ON m.id=scope.id
            JOIN core.media_summary summary ON summary.id=m.id
            JOIN core.provider p ON p.id=m.provider_id
            LEFT JOIN core.song song ON song.id=m.id
            LEFT JOIN core.video video ON video.id=m.id
            LEFT JOIN core.media_summary album_summary ON album_summary.id=song.album_id
            LEFT JOIN core.album album ON album.id=m.id
            LEFT JOIN core.playlist playlist ON playlist.id=m.id
            LEFT JOIN core."user" owner ON owner.id=playlist.owner_id
            LEFT JOIN core.station station ON station.id=m.id
            LEFT JOIN core.station_country country ON country.source_key=station.country_key
            LEFT JOIN core.station_codec codec ON codec.source_key=station.codec_key
            WHERE {visible_sql()}
        """).bindparams(bindparam("public_ids", type_=ARRAY(String)))
        rows = (
            await session.execute(statement, dict(public_ids=public_ids, user_id=user_id))
        ).mappings()
        batch.media = {row["public_id"]: dict(row) for row in rows}
        ids = [row["id"] for row in batch.media.values()]
        if not ids:
            return Result[CatalogBatch].ok(batch)
        credits = text("""SELECT credit.media_id, artist.name, artist.image_id, artist.provider_url,
                identity.public_id, COALESCE(provider.name, parent_provider.name) AS provider_name
            FROM core.media_artist credit
                    JOIN core.artist artist ON artist.source_key=credit.artist_key
            JOIN core.media parent ON parent.id=credit.media_id
            JOIN core.provider parent_provider ON parent_provider.id=parent.provider_id
            LEFT JOIN core.media identity ON identity.id=artist.media_id
            LEFT JOIN core.provider provider ON provider.id=identity.provider_id
            WHERE credit.media_id = ANY(:ids) ORDER BY artist.media_id, artist.source_key
        """).bindparams(bindparam("ids", type_=ARRAY(Integer)))
        for row in (await session.execute(credits, dict(ids=ids))).mappings():
            batch.credits.setdefault(row["media_id"], []).append(dict(row))
        # Playlist contributors are user-specific metadata, never provider lookups.
        contributors = text("""SELECT c.playlist_id, c.role_key, u.public_id, u.username
            FROM core.playlist_contributor c JOIN core."user" u ON u.id=c.user_id
            WHERE c.playlist_id = ANY(:ids) ORDER BY c.user_id""").bindparams(
            bindparam("ids", type_=ARRAY(Integer))
        )
        by_id = {row["id"]: row for row in batch.media.values()}
        for row in (await session.execute(contributors, dict(ids=ids))).mappings():
            by_id[row["playlist_id"]].setdefault("contributors", []).append(dict(row))
        image_ids = {
            row[key]
            for row in batch.media.values()
            for key in ("image_id", "owner_image_id")
            if row[key] is not None
        }
        image_ids.update(
            credit["image_id"]
            for credits in batch.credits.values()
            for credit in credits
            if credit["image_id"] is not None
        )
        if image_ids:
            images = text("""SELECT i.id, i.public_id, i.dominant_color, o.bucket, o.key
                FROM core.image i JOIN core.storage_object o ON o.id=i.storage_object_id
                WHERE i.id = ANY(:ids)""").bindparams(bindparam("ids", type_=ARRAY(Integer)))
            batch.images = {
                row["id"]: dict(row)
                for row in (await session.execute(images, dict(ids=list(image_ids)))).mappings()
            }
        file_ids = {
            row["storage_object_id"]
            for row in batch.media.values()
            if row["storage_object_id"] is not None
        }
        if file_ids:
            files = text(
                "SELECT id, bucket, key FROM core.storage_object WHERE id = ANY(:ids)"
            ).bindparams(bindparam("ids", type_=ARRAY(Integer)))
            batch.files = {
                row["id"]: dict(row)
                for row in (await session.execute(files, dict(ids=list(file_ids)))).mappings()
            }
        return Result[CatalogBatch].ok(batch)
