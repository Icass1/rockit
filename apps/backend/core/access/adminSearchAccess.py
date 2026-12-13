from logging import Logger

from sqlalchemy import Float, Integer, String, bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.media.image import Image
from core.models.searchIndex import SearchIndexEntry
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)

EXACT_MATCH_SCORE = 100.0

# pg_trgm's own default operator threshold (`pg_trgm.similarity_threshold`); below
# this a name isn't considered a plausible fuzzy match.
FUZZY_SCORE_CUTOFF = 30.0


class AdminSearchAccess:
    @staticmethod
    def get_search_index_fragment() -> str:
        """Search the persistent core catalog, independent of provider activation."""
        return """SELECT m.id AS internal_id, m.public_id, summary.name,
            concat_ws(', ',
                (SELECT string_agg(DISTINCT a.name, ', ' ORDER BY a.name)
                    FROM core.media_artist credit
                    JOIN core.artist a ON a.source_key=credit.artist_key
                    WHERE credit.media_id=m.id OR credit.media_id=song.album_id),
                album.name, playlist.owner_name) AS subtitle,
            m.media_type_key, provider.name AS provider_name,
            COALESCE(summary.image_id, album.image_id) AS image_id
            FROM core.media m JOIN core.media_summary summary ON summary.id=m.id
            JOIN core.provider provider ON provider.id=m.provider_id
            LEFT JOIN core.song song ON song.id=m.id
            LEFT JOIN core.media_summary album ON album.id=song.album_id
            LEFT JOIN core.playlist playlist ON playlist.id=m.id"""

    @staticmethod
    @safe_async
    async def search_media_index_async(
        session: AsyncSession, query: str, limit: int
    ) -> Result[list[SearchIndexEntry]]:
        """Search every searchable media item (song, album, artist, video, playlist,
        radio station, ...) across all providers that contribute a search index
        fragment.

        Ranks exact internal id / public id matches first, then by PostgreSQL
        trigram similarity (pg_trgm) on both the item name and its related
        context (e.g. artist / channel / album names in the subtitle column),
        and applies the limit directly in the database instead of scoring the
        full catalog in Python.
        """

        search_index_cte = AdminSearchAccess.get_search_index_fragment()
        if not search_index_cte:
            return Result(code=ResultCode.OK, message="OK", result=[])

        query_id = int(query) if query.isdigit() else None

        sql = f"""
        WITH search_index AS (
            {search_index_cte}
        )
        SELECT
            internal_id,
            public_id,
            name,
            subtitle,
            media_type_key,
            provider_name,
            image_id,
            score
        FROM (
            SELECT
                si.*,
                CASE
                    WHEN :query_id IS NOT NULL AND si.internal_id = :query_id THEN :exact_score
                    WHEN si.public_id = :query THEN :exact_score
                    WHEN starts_with(si.public_id, :query) THEN :exact_score
                    ELSE GREATEST(
                        similarity(lower(si.name), lower(:query)),
                        word_similarity(lower(:query), lower(si.name)),
                        similarity(lower(si.subtitle), lower(:query)),
                        word_similarity(lower(:query), lower(si.subtitle))
                    ) * 100.0
                END AS score
            FROM search_index si
        ) ranked
        WHERE score >= :score_cutoff
        ORDER BY score DESC
        LIMIT :limit
        """

        result = await session.execute(
            text(sql).bindparams(
                bindparam("query", value=query, type_=String),
                # explicit Integer type required: query_id is None for non-numeric
                # queries, and asyncpg can't infer a NULL param's type on its own.
                bindparam("query_id", value=query_id, type_=Integer),
                bindparam("exact_score", value=EXACT_MATCH_SCORE, type_=Float),
                bindparam("score_cutoff", value=FUZZY_SCORE_CUTOFF, type_=Float),
                bindparam("limit", value=limit, type_=Integer),
            )
        )
        rows = result.fetchall()

        image_urls = await Image.get_internal_image_urls_by_ids_async(
            session=session, image_ids=[row[6] for row in rows]
        )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[
                SearchIndexEntry(
                    internal_id=int(row[0]),
                    public_id=row[1],
                    name=row[2],
                    subtitle=row[3],
                    media_type_key=int(row[4]),
                    provider_name=row[5],
                    image_url=image_urls.get(row[6]),
                    score=float(row[7]),
                )
                for row in rows
            ],
        )
