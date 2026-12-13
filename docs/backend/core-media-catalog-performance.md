# Core media catalog: performance and verification

Measured on 2026-12-13. The original implementation reproduced the requested slow
library: its first five-sample library run had a **4,703.97 ms median**. A repeat
against the original source measured the two library-page data requests together
at **4,617.12 ms**. The core implementation reduced that combined load to
**670.36 ms**, an **85.5% reduction**.

## Results

The comparison below uses the same database, machine, test account, and benchmark
script. Each case has one excluded warmup followed by five measured requests.
Times include real PostgreSQL, session authentication, response construction and
JSON serialization through FastAPI and httpx's ASGI transport.

| Request | Original median (ms) | Core median (ms) | Reduction | SQL statements | Provider lookups |
| --- | ---: | ---: | ---: | ---: | ---: |
| Library page data (library + stats concurrently) | 4617.12 | 670.36 | 85.5% | 138 → 34 | 3 → 0 |
| Library response | 4657.97 | 541.80 | 88.4% | 116 → 12 | 3 → 0 |
| Home response | 671.51 | 388.73 | 42.1% | 89 → 28 | 1 → 0 |
| Library statistics | 510.47 | 390.23 | 23.6% | 22 → 22 | 0 → 0 |
| Playlist first 100 entries | 206.72 | 147.52 | 28.6% | 37 → 26 | 1 → 0 |

“Provider lookups” counts calls to media provider getter methods; these are
in-process calls and may use either local queries or remote services. The seeded
metadata is complete, so neither version needs remote provider HTTP requests.
SQL counts cover SQLAlchemy-issued statements, including authentication.

Raw samples, maximum times, response sizes, and the initial reproduction are in
[benchmarks/core-media-catalog.json](benchmarks/core-media-catalog.json).

## Fixture and limits

- PostgreSQL 17.7 and Python 3.12.13 in a disposable local database.
- 1,800 Spotify albums, 12 tracks each: 21,600 tracks and 100 artist identities.
- Library roots: all 1,800 albums, one individual song per album, and one playlist.
- The playlist contains all 21,600 tracks; its first page returns 100 entries.
- Listening history contains one play and one interval per track, plus recently
  opened albums and the playlist.
- Shared artwork, locally complete metadata, and no downloaded audio files.
- The library response remains approximately 3.94 MB and retains all 3,601 roots.
  A song's embedded album now has its actual undownloaded count rather than zero.

The library-page case concurrently requests `/user/library/medias` and
`POST /stats/user` with the same 30-day parameters used by the web loader. It
excludes other layout requests, TCP transfer, React rendering, artwork downloads,
and mobile rendering. These are service/data-loading measurements, not browser
paint times or a production latency guarantee. Imports and download throughput
were not benchmarked. No sleeps, network throttling, or latency mocks were used.

The original source was run from a temporary `git archive` of commit
`5f1b5311f60e4d5f9cc317bdbec31e0dc63be11e`, with the same benchmark script copied
into that source tree. Both implementations read the identical seeded database.
The final runs were sequential, with test runners stopped.

## Implementation

`core.media` remains the identity and rating record. New persistent core tables
hold media summaries, typed song/video/album/artist/playlist/station fields,
artist credits and genres, collection membership, contributor permissions,
per-user disabled/expanded state, and radio metadata. The number of queried core
tables no longer grows as providers are added. Each table is declared as a typed
SQLAlchemy ORM model in its own file under `core/access/db/ormModels/` and
registered through `core/access/db/db.py`.

Home, library, library search, collection pages, queue pages, basic single-media
lookups, navigation summaries and statistics use these core records. Album and
playlist summaries have unloaded children; explicit collection requests retain
pagination, ordering, duplicate occurrences, visibility and cycle handling.
Provider integration remains available for discovery, imports, downloads,
provider-specific operations, and optional detail enrichment.

Each provider business owns one `MediaPublisher` in `<business>/framework/coreMedia.py`,
built from its `access/mediaDataAccess.py` reader. Provider framework methods call
`core_media.publish_async(...)` after their provider write succeeds. Core first keeps
only the media IDs that belong to that business (matched on the registered provider
module), the reader turns those IDs into typed `MediaWriteData`, and only
`core.access.mediaWriteAccess` inserts, updates or deletes core catalog rows. The same
session keeps provider and core changes in one transaction, and the caller owns the
commit. There is no ORM write hook or synchronization trigger.

This explicit flow covers imports, metadata reviews, download reference changes,
playlist edits, permissions and per-user collection state. Single playlist-entry
edits (adding, removing, disabling, enabling or expanding one entry) use
`publish_items_async`, which rewrites only those entries and their per-user state
instead of the whole playlist. Core handles its own bulk file cleanup after the
provider file records are cleared.

The same publishers rebuild the catalog, so each provider's mapping to core exists
once. Migration 12 queues a rebuild of every business in
`core.catalog_rebuild_request`; startup applies queued rebuilds in one transaction,
under an advisory lock, before the backend serves requests, then refreshes planner
statistics. Upgrading an existing installation therefore pauses startup while the
catalog is backfilled. To repair drift after database edits made outside the
application, run `python -m apps.backend catalog-rebuild [--business spotify]`.

Tests guard the explicit flow in two ways: a static check fails when a provider
framework function writes catalog data through provider access without publishing,
and persistence tests compare core after incremental publishes with a full rebuild.

Artwork and file references stay in core storage records; public object URLs are
built at response time and artwork URLs are reused within a request. Bulk lookup
uses typed PostgreSQL arrays, including a tested request with more than 33,000
identifiers. The stats album lookup scopes song IDs as one indexed array lookup,
and resolves album credits through indexed lookups rather than repeating a
catalog-wide aggregation.

`GET /media/{public_id}` supplies the core summary.
`GET /media/{public_id}/details` supplies optional provider metadata separately,
with the same visibility check and a five-second enrichment timeout. The shared
web/native media-information hook requests these extras when opened, retains
core fields and manual genre overrides, and tolerates provider failure.

## Reproduction

Use a dedicated PostgreSQL server with permission to create disposable databases.
Copy `apps/backend/.env.test.example` to a private environment file, set its
`DB_HOST`, `DB_PORT`, `DB_USER`, and `DB_PASSWORD`, and use a **new** database name
starting with `rockit_media_bench_`. The harness refuses other database names and
never drops an existing database.

From the repository root:

```sh
ENV_FILE=/tmp/rockit-media-bench.env PYTHONPATH=apps/backend \
  uv run --project apps/backend python \
  apps/backend/tests/performance/media_browse_benchmark.py \
  --seed --albums 1800 --samples 5 --output /tmp/media-before.json
```

For a before/after comparison, run the seed command against the original source
using this same script. Then run the new source against that database without
`--seed`; startup applies the catalog migration:

```sh
ENV_FILE=/tmp/rockit-media-bench.env PYTHONPATH=apps/backend \
  uv run --project apps/backend python \
  apps/backend/tests/performance/media_browse_benchmark.py \
  --albums 1800 --samples 5 --output /tmp/media-after.json
```

Each run also saves synthetic JSON response snapshots beside its report. Use
those to inspect item identities, counts, order, and payload size.

## Verification

- Full backend suite with real PostgreSQL: 972 tests and 43 subtests passed
  (`--ignore=tests/integration/listening_rewards`, as required by the backend guide).
- Core persistence checks cover explicit provider writes, rebuild idempotency and repair,
  item-level playlist publishing, incremental-versus-rebuild parity, disabled providers,
  transactional edits and rollback, private access revocation, duplicate playlist
  entries, per-user state, radio metadata, detail failure and bulk array lookup.
- PostgreSQL plan checks cover small listening ranges and many played albums
  alongside a large unplayed credit catalog.
- Ruff lint/format and backend Pyright passed.
- DTOs and ORM constructors regenerated twice with no changes on the second run.
  The constructor generator distinguishes client defaults from database server defaults.
  Dictionary default factories now produce
  object defaults in generated Zod schemas.
- Frontend suite: 197 tests passed; workspace type checks and web lint passed.
- Native device/emulator execution and browser paint timing were not performed.
