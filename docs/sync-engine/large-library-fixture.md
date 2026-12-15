# Large-library fixture

The sync engine's budgets (migration plan §2 and §6.2) are measured against a
synthetic library of 1,000 artists, 3,000 albums, 50,000 songs and 300
playlists, ten of which hold 5,000 entries. Every album, playlist and song is in
the library, so a bootstrap carries about 106,600 rows.

The fixture lives in `core/framework/sync/syncFixture.py` (`LARGE_LIBRARY`, and
`SMALL_LIBRARY` of the same form for regular test runs). It inserts with
set-based statements, so seeding the large library takes seconds.

## Backend tests

`tests/integration/sync/test_sync_large_library.py` seeds the fixture into a
disposable database and builds a full bootstrap from it. It needs
`ROCKIT_TEST_DATABASE_URL`, like the other integration tests, and uses the small
shape unless `ROCKIT_SYNC_LARGE_LIBRARY=1` is set:

```sh
ROCKIT_SYNC_LARGE_LIBRARY=1 ROCKIT_TEST_DATABASE_URL=postgresql+asyncpg://… \
  uv run --project apps/backend pytest apps/backend/tests/integration/sync/test_sync_large_library.py -s
```

## Sync-lab

Seed a development database for one user, then sign in to the sync-lab as that
user:

```sh
ENV_FILE=path/to/development.env uv run --project apps/backend \
  python -m apps.backend --user-id <id> seed-sync-fixture
```

Add `--small` for the small shape. Each run adds a new copy of the library, so
seed a fresh account rather than one you use.

Select the database with the `ENV_FILE` environment variable. The `--env` flag
and `ROCKIT_ENV_FILE` do not reliably select it: settings load before `--env` is
read, and `apps/backend/.env` overrides `ROCKIT_ENV_FILE`.

## Measurements

| Date | Where | Library | Seed | Server bootstrap build |
| --- | --- | --- | --- | --- |
| 2026-12-15 | Local PostgreSQL 17, backend test | `LARGE_LIBRARY`, 106,600 rows | 6.1 s | 23.9 s, 321 batches |
