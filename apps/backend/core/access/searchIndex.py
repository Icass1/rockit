"""The search index over core media, shared by admin, library and collection search.

It reads only core tables, so searches find the edited names. Columns:
internal_id, public_id, name, subtitle, media_type_key, provider_name, image_id.
"""

from core.enums.mediaTypeEnum import MediaTypeEnum


def search_index_query() -> str:
    """One row per searchable media. The subtitle carries related names to match on."""
    return f"""    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           s.name AS name,
           CONCAT_WS(', ',
               (SELECT NULLIF(string_agg(a.name, ', ' ORDER BY sa.position), '')
                FROM core.song_artist sa JOIN core.artist a ON a.id = sa.artist_id
                WHERE sa.song_id = s.id),
               NULLIF(al.name, '')
           ) AS subtitle,
           {MediaTypeEnum.SONG.value} AS media_type_key,
           p.name AS provider_name,
           COALESCE(s.image_id, al.image_id) AS image_id
    FROM core.song s
    JOIN core.media cm ON cm.id = s.id
    JOIN core.provider p ON p.id = cm.provider_id
    LEFT JOIN core.album al ON al.id = s.album_id

    UNION ALL

    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           v.name AS name,
           (SELECT NULLIF(string_agg(a.name, ', ' ORDER BY va.position), '')
            FROM core.video_artist va JOIN core.artist a ON a.id = va.artist_id
            WHERE va.video_id = v.id) AS subtitle,
           {MediaTypeEnum.VIDEO.value} AS media_type_key,
           p.name AS provider_name,
           v.image_id AS image_id
    FROM core.video v
    JOIN core.media cm ON cm.id = v.id
    JOIN core.provider p ON p.id = cm.provider_id

    UNION ALL

    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           al.name AS name,
           (SELECT NULLIF(string_agg(a.name, ', ' ORDER BY aa.position), '')
            FROM core.album_artist aa JOIN core.artist a ON a.id = aa.artist_id
            WHERE aa.album_id = al.id) AS subtitle,
           {MediaTypeEnum.ALBUM.value} AS media_type_key,
           p.name AS provider_name,
           al.image_id AS image_id
    FROM core.album al
    JOIN core.media cm ON cm.id = al.id
    JOIN core.provider p ON p.id = cm.provider_id

    UNION ALL

    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           a.name AS name,
           NULL AS subtitle,
           {MediaTypeEnum.ARTIST.value} AS media_type_key,
           p.name AS provider_name,
           a.image_id AS image_id
    FROM core.artist a
    JOIN core.media cm ON cm.id = a.id
    JOIN core.provider p ON p.id = cm.provider_id

    UNION ALL

    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           pl.name AS name,
           pl.owner_name AS subtitle,
           {MediaTypeEnum.PLAYLIST.value} AS media_type_key,
           p.name AS provider_name,
           pl.image_id AS image_id
    FROM core.playlist pl
    JOIN core.media cm ON cm.id = pl.id
    JOIN core.provider p ON p.id = cm.provider_id

    UNION ALL

    SELECT cm.id AS internal_id,
           cm.public_id AS public_id,
           st.name AS name,
           st.tags AS subtitle,
           {MediaTypeEnum.RADIO.value} AS media_type_key,
           p.name AS provider_name,
           CAST(NULL AS INTEGER) AS image_id
    FROM core.station st
    JOIN core.media cm ON cm.id = st.id
    JOIN core.provider p ON p.id = cm.provider_id"""
