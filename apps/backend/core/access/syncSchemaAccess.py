"""DDL for the sync engine's change log, kept in its own ``sync`` schema.

Row triggers on the watched core tables append every change to ``sync.change`` and
send one ``rockit_sync`` notification per transaction. The registered sync sources
name the tables to watch and resolve each change to the users it affects, so new
synced data needs no new trigger SQL.
Drop everything with ``DROP SCHEMA sync CASCADE``.
"""

import re
from collections.abc import Sequence

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

SYNC_NOTIFY_CHANNEL = "rockit_sync"
# Watched table names are written into DDL, so only plain identifiers are accepted.
_TABLE_NAME = re.compile(r"[a-z_][a-z0-9_]*")

_STATEMENTS: tuple[str, ...] = (
    "CREATE SCHEMA IF NOT EXISTS sync",
    """
    CREATE TABLE IF NOT EXISTS sync.change (
        id BIGSERIAL PRIMARY KEY,
        seq BIGINT UNIQUE,
        txid XID8 NOT NULL DEFAULT pg_current_xact_id(),
        table_name TEXT NOT NULL,
        op CHAR(1) NOT NULL,
        row_data JSONB NOT NULL,
        old_data JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE SEQUENCE IF NOT EXISTS sync.change_commit_seq",
    # Accepted mutation ids, so a mutation a client resends after a lost reply runs once.
    """
    CREATE TABLE IF NOT EXISTS sync.applied_mutation (
        mutation_id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_sync_applied_mutation_created_at "
    "ON sync.applied_mutation (created_at)",
    "CREATE INDEX IF NOT EXISTS ix_sync_change_created_at ON sync.change (created_at)",
    "CREATE INDEX IF NOT EXISTS ix_sync_change_pending ON sync.change (txid) WHERE seq IS NULL",
    # Clients read the log by ``seq``. A transaction numbers its rows only at commit,
    # under a short advisory lock, so ``seq`` follows commit order: once a reader sees
    # a seq, no smaller seq can appear later, and a cursor never skips a change.
    f"""
    CREATE OR REPLACE FUNCTION sync.assign_commit_seq() RETURNS trigger AS $$
    BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM sync.change WHERE txid = pg_current_xact_id() AND seq IS NULL
        ) THEN
            RETURN NULL;
        END IF;
        PERFORM pg_advisory_xact_lock({0x5359_4E43});
        UPDATE sync.change SET seq = nextval('sync.change_commit_seq')
        WHERE txid = pg_current_xact_id() AND seq IS NULL;
        RETURN NULL;
    END;
    $$ LANGUAGE plpgsql
    """,
    """
    DO $$
    BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgname = 'sync_assign_commit_seq'
            AND tgrelid = 'sync.change'::regclass
        ) THEN
            CREATE CONSTRAINT TRIGGER sync_assign_commit_seq
            AFTER INSERT ON sync.change
            DEFERRABLE INITIALLY DEFERRED
            FOR EACH ROW EXECUTE FUNCTION sync.assign_commit_seq();
        END IF;
    END
    $$
    """,
    f"""
    CREATE OR REPLACE FUNCTION sync.record_change() RETURNS trigger AS $$
    BEGIN
        IF TG_OP = 'DELETE' THEN
            INSERT INTO sync.change (table_name, op, row_data)
            VALUES (TG_TABLE_NAME, 'D', to_jsonb(OLD));
        ELSIF TG_OP = 'UPDATE' THEN
            IF to_jsonb(NEW) = to_jsonb(OLD) THEN
                RETURN NULL;
            END IF;
            INSERT INTO sync.change (table_name, op, row_data, old_data)
            VALUES (TG_TABLE_NAME, 'U', to_jsonb(NEW), to_jsonb(OLD));
        ELSE
            INSERT INTO sync.change (table_name, op, row_data)
            VALUES (TG_TABLE_NAME, 'I', to_jsonb(NEW));
        END IF;
        -- A constant payload lets Postgres fold a transaction's notifications into one.
        PERFORM pg_notify('{SYNC_NOTIFY_CHANNEL}', '');
        RETURN NULL;
    END;
    $$ LANGUAGE plpgsql
    """,
)


def _trigger_statement(table: str) -> str:
    """Install the change-log trigger on one core table, once."""
    return f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_trigger
                WHERE tgname = 'sync_record_{table}'
                AND tgrelid = 'core.{table}'::regclass
            ) THEN
                CREATE TRIGGER sync_record_{table}
                AFTER INSERT OR UPDATE OR DELETE ON core.{table}
                FOR EACH ROW EXECUTE FUNCTION sync.record_change();
            END IF;
        END
        $$
        """


class SyncSchemaAccess:
    @staticmethod
    async def install_async(engine: AsyncEngine, watched_tables: Sequence[str]) -> ResultCode:
        """Create the change log, its trigger function and a trigger per watched table.

        Triggers are only added: a table no source watches any more keeps logging,
        and its changes are ignored, until it is dropped with the ``sync`` schema.
        """
        invalid = [table for table in watched_tables if not _TABLE_NAME.fullmatch(table)]
        if invalid:
            logger.error(f"Refusing to watch tables with invalid names: {invalid}")
            return ResultCode(code=ResultCode.BAD_REQUEST, message="SYNC_INVALID_WATCHED_TABLE")
        try:
            async with engine.begin() as conn:
                for statement in (*_STATEMENTS, *map(_trigger_statement, watched_tables)):
                    await conn.execute(text(statement))
        except Exception as e:
            logger.error(f"Could not install the sync change log. ({e})")
            return ResultCode(code=ResultCode.GENERAL_ERROR, message=str(e))
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def prune_async(engine: AsyncEngine, keep_days: int) -> Result[int]:
        """Delete changes older than ``keep_days``; clients behind that re-bootstrap."""
        try:
            async with engine.begin() as conn:
                result = await conn.execute(
                    text(
                        "DELETE FROM sync.change "
                        "WHERE created_at < NOW() - make_interval(days => :days)"
                    ),
                    {"days": keep_days},
                )
                await conn.execute(
                    text(
                        "DELETE FROM sync.applied_mutation "
                        "WHERE created_at < NOW() - make_interval(days => :days)"
                    ),
                    {"days": keep_days},
                )
        except Exception as e:
            logger.error(f"Could not prune the sync change log. ({e})")
            return Result(code=ResultCode.GENERAL_ERROR, message=str(e))
        return Result[int].ok(int(getattr(result, "rowcount", 0) or 0))
