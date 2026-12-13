"""Generate transactional projections from provider-owned field mappings.

Triggers cover ORM, bulk SQL, imports and administrative edits alike. They touch
only the changed row. Core readers never execute these provider projections.
"""

from dataclasses import dataclass
from hashlib import sha256
from importlib import import_module
from pathlib import Path


@dataclass(frozen=True)
class CatalogProjection:
    source: str
    target: str
    columns: dict[str, str]
    keys: tuple[str, ...]
    predicate: str = "TRUE"


projections: list[CatalogProjection] = []


def register(
    source: str,
    target: str,
    columns: dict[str, str],
    keys: tuple[str, ...] = ("id",),
    predicate: str = "TRUE",
) -> None:
    """Expressions use the source-row alias s; mappings are trusted application SQL."""
    projections.append(CatalogProjection(source, target, columns, keys, predicate))


def source_key(table: str, column: str = "id") -> str:
    return f"'{table}:' || s.{column}::text"


def register_media(
    source: str,
    kind: str,
    fields: dict[str, str],
    name: str = "name",
    image: str = "s.image_id",
    url: str = "''",
) -> None:
    register(
        source, "media_summary", dict(id="s.id", name=f"s.{name}", image_id=image, provider_url=url)
    )
    register(source, kind, dict(id="s.id", **fields))


def register_artist(source: str, url: str = "''", has_media: bool = True) -> None:
    fields = dict(
        source_key=source_key(source),
        media_id="s.id" if has_media else "NULL",
        name="s.name",
        image_id="s.image_id",
        provider_url=url,
    )
    register(source, "artist", fields, keys=("source_key",))
    if has_media:
        register(
            source,
            "media_summary",
            dict(id="s.id", name="s.name", image_id="s.image_id", provider_url=url),
        )


def register_credits(source: str, parent: str, artist: str, artist_table: str) -> None:
    register(
        source,
        "media_artist",
        dict(media_id=f"s.{parent}", artist_key=source_key(artist_table, artist)),
        keys=("media_id", "artist_key"),
    )


def register_album_items(source: str) -> None:
    register(
        source,
        "collection_item",
        dict(
            source_key=source_key(source),
            parent_id="s.album_id",
            media_id="s.id",
            position="s.disc_number::bigint * 1000000 + s.track_number",
            added_at="s.date_added",
            disabled="FALSE",
        ),
        keys=("source_key",),
        predicate="s.album_id IS NOT NULL",
    )


def statements() -> tuple[str, ...]:
    """Discover installed providers, backfill in dependency order, then install triggers."""
    root = Path(__file__).resolve().parents[2]
    for path in sorted(root.glob("*/access/catalogProjection.py")):
        if path != Path(__file__).resolve():
            import_module(".".join(path.relative_to(root).with_suffix("").parts))
    # Artist and genre rows must exist before credits; edges before user edge state.
    rank = {
        "media_summary": 0,
        "album": 1,
        "song": 1,
        "video": 1,
        "playlist": 1,
        "station": 1,
        "artist": 1,
        "genre": 1,
        "station_tag": 1,
        "station_country": 1,
        "station_codec": 1,
        "collection_item": 2,
    }
    ordered = sorted(projections, key=lambda p: rank.get(p.target, 3))
    # Hold source writes across snapshot backfill and trigger installation. A
    # concurrent import must not commit into the gap between those operations.
    result: list[str] = [
        "LOCK TABLE "
        + ", ".join(sorted({p.source for p in ordered}))
        + " IN SHARE ROW EXCLUSIVE MODE"
    ]
    for projection in ordered:
        names = ", ".join(projection.columns)
        values = ", ".join(projection.columns.values())
        keys = ", ".join(projection.keys)
        updates = ", ".join(
            f"{key}=EXCLUDED.{key}" for key in projection.columns if key not in projection.keys
        )
        conflict = f"DO UPDATE SET {updates}" if updates else "DO NOTHING"
        insert = (
            f"INSERT INTO core.{projection.target} ({names}) SELECT {values} "
            f"FROM {projection.source} s WHERE {projection.predicate} "
            f"ON CONFLICT ({keys}) {conflict}"
        )
        result.append(insert)
        old_keys = " AND ".join(
            f"{key}=({projection.columns[key].replace('s.', 'OLD.')})" for key in projection.keys
        )
        new_values = values.replace("s.", "NEW.")
        predicate = projection.predicate.replace("s.", "NEW.")
        # An UPDATE preserves the existing projection row and its dependent user
        # state. Delete only when the projected key or eligibility actually changed.
        changed = " OR ".join(
            f"({projection.columns[key].replace('s.', 'OLD.')}) IS DISTINCT FROM "
            f"({projection.columns[key].replace('s.', 'NEW.')})"
            for key in projection.keys
        )
        identity = f"{projection.source}:{projection.target}"
        name = "sync_catalog_" + sha256(identity.encode()).hexdigest()[:16]
        result.extend(
            (
                f"""CREATE OR REPLACE FUNCTION core.{name}() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM core.{projection.target} WHERE {old_keys};
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF ({changed}) OR NOT ({predicate}) THEN
            DELETE FROM core.{projection.target} WHERE {old_keys};
        END IF;
    END IF;
    IF {predicate} THEN
        INSERT INTO core.{projection.target} ({names}) VALUES ({new_values})
        ON CONFLICT ({keys}) {conflict};
    END IF;
    RETURN NEW;
END $$""",
                f"DROP TRIGGER IF EXISTS {name} ON {projection.source}",
                f"CREATE TRIGGER {name} AFTER INSERT OR UPDATE OR DELETE "
                f"ON {projection.source} FOR EACH ROW EXECUTE FUNCTION core.{name}()",
            )
        )
    return tuple(result)
