def build_cte(name: str, fragments: list[str], *, inline: bool = False) -> str:
    """Wrap UNION ALL'd SELECT fragments in a named CTE."""
    materialization = "NOT MATERIALIZED " if inline else ""
    return f"{name} AS {materialization}(\n" + "\n\nUNION ALL\n\n".join(fragments) + "\n)"


def empty_cte(name: str, columns: list[tuple[str, str]]) -> str:
    """Return a zero-row CTE with the correct column names and types."""
    cols = ", ".join(f"NULL::{t} AS {c}" for c, t in columns)
    return f"{name} AS (SELECT {cols} WHERE false)"


def get_recommendation_playlist_edges_cte(*, inline: bool = False) -> str:
    return build_cte(
        "recommendation_playlist_edges",
        [
            """SELECT item.parent_id AS playlist_id, item.media_id
        FROM core.collection_item item JOIN core.media parent ON parent.id=item.parent_id
        JOIN core.playlist playlist ON playlist.id=parent.id
        WHERE parent.media_type_key=3 AND playlist.is_public AND NOT item.disabled"""
        ],
        inline=inline,
    )


def get_media_info_cte(*, inline: bool = False) -> str:
    return build_cte(
        "media_info",
        [
            """SELECT m.id AS media_id,
        COALESCE(song.real_duration_ms, video.real_duration_ms,
            song.duration_ms, video.duration_ms, 0) AS duration_ms,
        m.public_id, summary.name AS media_name,
        COALESCE(summary.image_id, album.image_id) AS image_id, m.media_type_key
        FROM core.media m JOIN core.media_summary summary ON summary.id=m.id
        LEFT JOIN core.song song ON song.id=m.id
        LEFT JOIN core.video video ON video.id=m.id
        LEFT JOIN core.media_summary album ON album.id=song.album_id
        WHERE m.media_type_key IN (4, 5)"""
        ],
        inline=inline,
    )


def get_artist_info_cte(*, inline: bool = False) -> str:
    return build_cte(
        "artist_info",
        [
            """SELECT credit.media_id,
        COALESCE(identity.public_id, parent.public_id) AS artist_public_id,
        artist.name AS artist_name, artist.image_id AS artist_image_id
        FROM core.media_artist credit
                    JOIN core.artist artist ON artist.source_key=credit.artist_key
        LEFT JOIN core.media identity ON identity.id=artist.media_id
        JOIN core.media parent ON parent.id=credit.media_id"""
        ],
        inline=inline,
    )


def get_genre_info_cte(*, inline: bool = False) -> str:
    return build_cte(
        "genre_info",
        [
            """SELECT DISTINCT credit.media_id, genre.name AS genre_name
        FROM core.media_artist credit
                    JOIN core.artist_genre link ON link.artist_key=credit.artist_key
        JOIN core.genre genre ON genre.source_key=link.genre_key"""
        ],
        inline=inline,
    )


def get_album_info_cte(*, inline: bool = False, media_ids_cte: str | None = None) -> str:
    # Resolve the selected IDs as one indexed array lookup. The boundary avoids
    # both full-catalog scans for small ranges and one lateral lookup per listen.
    songs = (
        "(SELECT scoped.* FROM core.song scoped WHERE scoped.id = ANY(ARRAY("
        f"SELECT scope.media_id FROM {media_ids_cte} scope)) OFFSET 0) song"
        if media_ids_cte
        else "core.song song"
    )
    return build_cte(
        "album_info",
        [
            f"""SELECT song.id AS media_id,
        identity.public_id AS album_public_id, summary.name AS album_name,
        summary.image_id AS album_image_id,
        (SELECT string_agg(DISTINCT artist.name, ', ' ORDER BY artist.name)
            FROM core.media_artist credit
            JOIN core.artist artist ON artist.source_key=credit.artist_key
            WHERE credit.media_id=song.album_id) AS album_artists
        FROM {songs}
        JOIN core.media identity ON identity.id=song.album_id
        JOIN core.media_summary summary ON summary.id=song.album_id"""
        ],
        inline=inline,
    )
