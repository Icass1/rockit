"""Named CTEs that stats and recommendation queries join against.

Each CTE reads only core tables, which hold the edited version of every media.
Providers keep their original source data separately and are not read here.
"""

from core.enums.mediaTypeEnum import MediaTypeEnum


def _cte(name: str, query: str, *, inline: bool) -> str:
    materialization = "NOT MATERIALIZED " if inline else ""
    return f"{name} AS {materialization}(\n{query}\n)"


def get_recommendation_playlist_edges_cte(*, inline: bool = False) -> str:
    """(playlist_id, media_id) for playlists made in Rockit.

    Imported playlists are left out so recommendations follow what users built.
    """
    query = """    SELECT pm.playlist_id, pm.media_id
    FROM   core.playlist_media pm
    JOIN   core.playlist       p  ON p.id = pm.playlist_id
    WHERE  p.owner_id IS NOT NULL
      AND  pm.disabled = FALSE"""
    return _cte("recommendation_playlist_edges", query, inline=inline)


def get_media_info_cte(*, inline: bool = False) -> str:
    """(media_id, duration_ms, public_id, media_name, image_id, media_type_key) for every
    song and video. A song without its own image uses its album's image."""
    query = f"""    SELECT s.id                                            AS media_id,
           CAST(COALESCE(s.real_duration_ms, s.duration_ms) AS BIGINT) AS duration_ms,
           cm.public_id                                    AS public_id,
           s.name                                          AS media_name,
           COALESCE(s.image_id, al.image_id)               AS image_id,
           {MediaTypeEnum.SONG.value}                      AS media_type_key
    FROM   core.song  s
    JOIN   core.media cm ON cm.id = s.id
    LEFT JOIN core.album al ON al.id = s.album_id

    UNION ALL

    SELECT v.id                                                AS media_id,
           CAST(COALESCE(v.real_duration_ms, v.duration_ms, 0) AS BIGINT) AS duration_ms,
           cm.public_id                                        AS public_id,
           v.name                                              AS media_name,
           v.image_id                                          AS image_id,
           {MediaTypeEnum.VIDEO.value}                         AS media_type_key
    FROM   core.video v
    JOIN   core.media cm ON cm.id = v.id"""
    return _cte("media_info", query, inline=inline)


def get_artist_info_cte(*, inline: bool = False) -> str:
    """(media_id, artist_public_id, artist_name, artist_image_id, artist_position), one row
    per credited artist of each song and video."""
    query = """    SELECT sa.song_id   AS media_id,
           cm.public_id AS artist_public_id,
           a.name       AS artist_name,
           a.image_id   AS artist_image_id,
           sa.position  AS artist_position
    FROM   core.song_artist sa
    JOIN   core.artist      a  ON a.id = sa.artist_id
    JOIN   core.media       cm ON cm.id = a.id

    UNION ALL

    SELECT va.video_id  AS media_id,
           cm.public_id AS artist_public_id,
           a.name       AS artist_name,
           a.image_id   AS artist_image_id,
           va.position  AS artist_position
    FROM   core.video_artist va
    JOIN   core.artist       a  ON a.id = va.artist_id
    JOIN   core.media        cm ON cm.id = a.id"""
    return _cte("artist_info", query, inline=inline)


def get_genre_info_cte(*, inline: bool = False) -> str:
    """(media_id, genre_name) from the genres of each song's artists. A song may appear
    several times."""
    query = """    SELECT sa.song_id AS media_id,
           g.name     AS genre_name
    FROM   core.song_artist  sa
    JOIN   core.artist_genre ag ON ag.artist_id = sa.artist_id
    JOIN   core.genre        g  ON g.id = ag.genre_id"""
    return _cte("genre_info", query, inline=inline)


def get_album_info_cte(*, inline: bool = False, media_ids_cte: str | None = None) -> str:
    """(media_id, album_public_id, album_name, album_image_id, album_artists) for songs in
    an album, optionally limited to the media IDs of another CTE."""
    scope = (
        f"\n    WHERE  s.id IN (SELECT media_id FROM {media_ids_cte})"
        if media_ids_cte is not None
        else ""
    )
    query = f"""    SELECT s.id         AS media_id,
           cm.public_id AS album_public_id,
           al.name      AS album_name,
           al.image_id  AS album_image_id,
           -- Sorted by name so the same album from two sources merges in rankings.
           (SELECT string_agg(DISTINCT artist.name, ', ' ORDER BY artist.name)
            FROM   core.album_artist aa
            JOIN   core.artist       artist ON artist.id = aa.artist_id
            WHERE  aa.album_id = al.id) AS album_artists
    FROM   core.song  s
    JOIN   core.album al ON al.id = s.album_id
    JOIN   core.media cm ON cm.id = al.id{scope}"""
    return _cte("album_info", query, inline=inline)
