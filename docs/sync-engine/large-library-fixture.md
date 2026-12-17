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

## Client benchmark

`scripts/sync-bench` feeds a real bootstrap through a real `SyncClient`: Zod
validation, the store, its indexes and a storage adapter. It reads the rows
the backend test dumps:

```sh
ROCKIT_SYNC_FIXTURE_DUMP=/tmp/large-bootstrap.jsonl ROCKIT_SYNC_LARGE_LIBRARY=1 \
  ROCKIT_TEST_DATABASE_URL=postgresql+asyncpg://… \
  uv run --project apps/backend pytest apps/backend/tests/integration/sync/test_sync_large_library.py
NODE_OPTIONS=--expose-gc node node_modules/tsx/dist/cli.mjs \
  --tsconfig tests/frontend/tsconfig.json scripts/sync-bench/node.ts /tmp/large-bootstrap.jsonl
node node_modules/tsx/dist/cli.mjs --tsconfig tests/frontend/tsconfig.json \
  scripts/sync-bench/browser.ts /tmp/large-bootstrap.jsonl
```

The browser run uses Playwright's Chromium with the IndexedDB adapter.
`SYNC_BENCH_STORAGE=memory` keeps the data in memory instead, and
`SYNC_BENCH_CHROMIUM` points at another Chromium build. It reports:

- `bootstrapMs`: from `welcome` until the last bootstrap message is applied in memory.
- `persistMs`: until the bootstrap is in storage.
- `heapMb`: heap growth across the bootstrap.
- `coldStartMs`: a new client loading the stored copy until it can render.
- `libraryQueryMs`: the sync-lab library selector over the whole library.
- `librarySelectorMs`: the apps' `selectLibraryItems` over the whole library,
  songs rebuilt with their album and artists rows; `librarySelectorRepeatMs`
  runs it again, reusing the rebuilt rows.
- `playlistIndexMs`: the user's playlists through `library.byType`.
- `unrelatedRerun`: whether a change to one row re-ran a query that reads another.

## Measurements

All rows use `LARGE_LIBRARY`: 106,600 rows (53,300 library, 3,300 collections,
50,000 media). Times are the range over three runs.

**Server** (local PostgreSQL 17, backend test, 2026-12-15): seeding takes 6.1 s.
Building the bootstrap took 23.9–25.0 s for 321 batches, about 75 ms per
200-row batch. Nearly all of it was Python, not SQL: PostgreSQL spent about
3.5 s executing the queries. The rest went to loading each album and its artists
again for every song batch (songs arrived in no particular order), expanding
`IN (...)` lists of 200 bound parameters, and garbage collection rescanning the
start-up heap and the bootstrap plan while hundreds of thousands of short-lived
objects were made.

The bootstrap now sends songs grouped by album, reads songs with one bound array
(`= ANY(...)`), builds 500-row batches, keeps its plan in untracked named tuples
and builds library rows only when a batch is sent. The connection builds up to
two batches ahead of the one it sends, each in its own session, and the server
freezes its start-up heap out of garbage collection (`gc.freeze()` in the
lifespan). Building the bootstrap now takes 11.2–11.7 s for 161 batches, through
a `SyncConnection` as well as from the source directly (the test freezes the heap
the way the server does, with a one-line pytest plugin calling `gc.collect()`
and `gc.freeze()` before the run; without it, 14 s).

**Client** (2026-12-15, on the development server, not on a phone):

| Runtime | Storage | Bootstrap in memory | Durable | Heap growth | Cold start | Library selector | Index lookup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Headless Chromium 156 | IndexedDB, one record per row (before) | 0.83–0.85 s | 6.9–7.6 s | 79–89 MB | 2.08–2.41 s | 24–26 ms | ≤ 0.2 ms |
| Headless Chromium 156 | IndexedDB, chunked base | 0.82–0.83 s | 1.27–1.28 s | 77 MB | 0.53 s | 25–27 ms | ≤ 0.2 ms |
| Headless Chromium 156 | Memory | 0.86 s | 0.93 s | 88 MB | 83 ms | 26 ms | 0.3 ms |
| Node 22 | Memory | 1.35–1.41 s | 1.43–1.49 s | 141 MB | 138–152 ms | 53–60 ms | 0.2–0.3 ms |

No run re-ran a query for an unrelated row. The iPhone PWA and the APK still
need to be measured on devices.

What the numbers say:

- Cold start from IndexedDB missed the 300 ms budget by about eight times with
  one record per row. The same load from memory takes 83 ms, so the time went
  to reading 106,600 records with `getAll()`, not to the store or its indexes.
  The adapter now keeps a base of 1,000 rows per record, stored as JSON, and
  reads every chunk at once, parsing each as it arrives; rows changed later
  sit on top as one record each and are folded into the base once they pass
  2,000. Cold start dropped to 0.53 s and persisting a bootstrap to 1.3 s.
- What remains is parsing 91 MB of JSON. Media rows are 63 MB of it (1,255
  bytes each, against 101 for a library row), because every song repeats its
  album and artists. The budget needs normalized catalog rows, where a song
  points to its album and artists instead of embedding them.
- Memory stays under 100 MB in Chromium, so paging `media` rows is not
  indicated by desktop numbers.
- The first-login wait is dominated by the server's bootstrap build (about
  11.5 s, down from 25 s), not by the client (under 1 s in memory).

### Normalized catalog rows (schema 3)

Songs and videos now name their album and artists by id; `albums` and
`artists` rows hold them once (`SCHEMA_VERSION` 3). Clients rebuild the API
shape in `selectPlayable`, keeping one object per row until a row it points at
changes.

These runs could not use the backend test's dump (no PostgreSQL role for it
here). Both dumps were written from the fixture's values with the backend's
own response models and `split_playable`, in the bootstrap's order and
batches. The old-shape dump's media rows average 1,214 bytes against 1,255
measured from the real dump, so the shapes match within a few percent.

| Rows | Library | Collections | Media | Albums | Artists | All |
| --- | --- | --- | --- | --- | --- | --- |
| Embedded (before) | 5.0 MB | 12.9 MB | 60.7 MB (1,214 B each) | — | — | 78.7 MB |
| Normalized | 5.0 MB | 12.9 MB | 25.0 MB (499 B each) | 1.0 MB | 0.2 MB | 44.2 MB |

Headless Chromium 158, IndexedDB, three runs each (2026-12-17):

| Shape | Bootstrap in memory | Durable | Heap growth | Cold start | Library selector | Repeat |
| --- | --- | --- | --- | --- | --- | --- |
| Embedded (before) | 0.82–0.87 s | 1.30–1.35 s | 74 MB | 547–559 ms | 22–28 ms | 14–22 ms |
| Normalized | 0.65–0.67 s | 0.90–0.92 s | 44 MB | 406–414 ms | 84–89 ms | 31–37 ms |

- Cold start dropped by about 140 ms (28 %), persisting a bootstrap by 0.4 s
  and the heap by 30 MB. It still misses the 300 ms budget; what remains is
  mostly the 12.9 MB of collection rows and the 5 MB of library rows.
- Rebuilding songs costs the library selector: the first run after a start
  rebuilds all 50,000 (store reads and new objects, about 60 ms more). Later
  runs reuse them and only check that no album or artist row changed (two
  table lookups per song), about 15 ms more than before. A start until the
  library can render still gets faster: cold start plus first run is about
  500 ms against 570 ms.
- An album or artist change makes every rebuilt song check its own rows once
  (about the cost of the first run, without the new objects); songs whose
  rows did not change keep their identity, so their rows do not re-render.
