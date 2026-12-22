# Sync engine platform migration plan

This plan moves every Rockit client — the Next desktop app, the Expo mobile app
as an iOS Home Screen PWA (React Native Web) and as the Android APK — onto the
local-first sync engine proven in `apps/sync-lab`. It covers the backend, the
shared packages and both applications.

The goal is that daily use never waits for the network. A progress bar on the
first login is the only acceptable wait.

[§12](#12-task-checklist) lists every task as a checklist. Tick items in the pull
request that completes them.

## 1. Decision: new data layer, existing apps, one slice at a time

We do not rewrite the applications and we do not patch the current data flow.
We build the new data layer completely, then move the existing applications
onto it one feature ("slice") at a time. Each slice deletes the old path for that
feature in the same pull request.

| Option                                 | Why not                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rewrite the apps from the sync-lab     | The sync-lab is about 1,000 lines of UI. The apps are about 460 (web) and 260 (mobile) source files, plus `packages/ui`, `packages/theme` and `packages/platform-browser`. Most of their value is platform work that took many iterations to get right: iOS PWA playback and safe areas, Android Bluetooth autoplay, Media Session, crossfade, loudness normalization, offline media, PiP. A rewrite would rebuild all of that while `develop` keeps shipping features it would also have to copy. |
| Refactor the current managers in place | The current flow is the problem. Web managers own atoms that are refreshed by about 154 `Http` calls, 21 WebSocket message types and `eventManager` listeners. Mobile skips managers and fetches inside about 40 hooks and components. Patching this leaves two sources of truth side by side.                                                                                                                                                                                                     |

The approach is safe because of how the engine is built: Postgres triggers write
every change to watched `core` tables into the change log. A feature that still
writes through REST therefore still updates every synced client. Migrated and
not-yet-migrated features never disagree about the data, so there is never a
period with two truths.

## 2. What "instant" means

These budgets are the acceptance criteria for every slice. They are measured on
a mid-range Android phone (APK), an iPhone PWA and desktop Chrome, using the
large-library fixture (§6.2).

| Interaction                                                          | Budget                                                                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Navigate to any screen whose data is synced                          | Content in the first frame after navigation; no skeleton, no spinner                                                           |
| Any user mutation (rename, like, add to playlist, reorder, settings) | Visible in the same frame as the input                                                                                         |
| Same mutation on the user's other connected devices                  | Under 500 ms on a normal connection                                                                                            |
| Cold start with local data                                           | Last-known data on screen within 300 ms of the JS bundle running                                                               |
| Offline                                                              | Every synced screen works; mutations queue and replay on reconnect                                                             |
| Remote-only data (provider search, recommendations, stats)           | Cached result first, refreshed in the background; a first-ever request may wait on the network, and this is the only exception |

Measured so far on the large-library fixture (`large-library-fixture.md`).
Only desktop-class Chromium on a development server has been measured; the
mid-range Android phone and the iPhone PWA are still to be measured on devices.

| Measurement                                                                             | Budget                      | Desktop-class Chromium                              | Android APK  | iPhone PWA   |
| --------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------- | ------------ | ------------ |
| Cold start from storage until it can render                                             | 300 ms                      | 0.53 s (IndexedDB)                                  | not measured | not measured |
| Memory growth after bootstrap                                                           | none set yet                | 77 MB                                               | not measured | not measured |
| First-login bootstrap, server build                                                     | none set yet (progress bar) | 11.5 s                                              | same server  | same server  |
| First-login bootstrap, client in memory / durable                                       | none set yet (progress bar) | 0.82 s / 1.3 s                                      | not measured | not measured |
| Library selector over the whole library                                                 | within the first frame      | 25 ms                                               | not measured | not measured |
| Build the queue of a 5,000-entry playlist (`selectCollectionQueue`)                     | within the first frame      | 10 ms                                               | not measured | not measured |
| Build "play library" over the whole library and 300 playlists (`selectLibraryPlayback`) | within the first frame      | 66 ms (was about 75 rounds of `/playable` requests) | not measured | not measured |

The network is still involved in three places, and the plan does not hide that:
provider search, the first time a catalog item outside the user's data is opened,
and the start of audio that is neither downloaded nor prefetched. Each has a
mitigation (§4.4, §8 S11), but none can be guaranteed instant.

## 3. Where the engine is today

On `refactor/sync-engine`:

**Backend** (`apps/backend/core/framework/sync`, about 2,500 lines)

- `SyncSource` plug-in interface: a snapshot (batched bootstrap with totals for
  the progress bar), `changes_async` (turns change-log rows into row operations
  for one user) and `rows_for_ids_async` (fetch and subscribe).
- `register_sync_source` and `@sync_mutation` registry. Features register
  themselves, so the engine knows nothing about media.
- Two sources so far: `MediaSyncSource`, with client tables `library`,
  `collections` and `media` and the playlist and library mutations, and
  `LikesSyncSource`, with the client table `likes` and `like.add` /
  `like.remove`. Liked media are roots of the media source's graph, so their
  rows are on the device whether or not they are in the library.
  `BookmarksSyncSource` adds the client table `bookmarks`, written by
  `bookmark.add`, `bookmark.update` and `bookmark.remove` (the client picks a
  new bookmark's id); queues read it for their sections.
- Change log: `sync.change` written by triggers, commit sequence, `NOTIFY
rockit_sync`, `sync.applied_mutation` for idempotency, 30-day pruning. A client
  whose cursor is older than the log re-bootstraps.
- `/sync/v1` WebSocket, separate from the playback socket `/ws`.
- Integration tests for the connection and the engine.

**Client** (`packages/shared/src/lib/sync`, `packages/platform-browser/src/sync`)

- `SyncClient`: hello/welcome, bootstrap staging, catch-up, live changes,
  optimistic mutations rebased on confirmed state, rejections, reconnect with
  backoff, subscribe/unsubscribe, fetching missing references.
- `SyncStore`: confirmed rows plus pending mutations replayed on top; one
  version atom per table.
- `memorySyncStorage` and an IndexedDB adapter.
- `syncSearch.ts`: local library search.
- Unit tests with a fake socket.

**Gaps that block a real app** (all addressed in Phase 1):

1. No native storage adapter for the APK.
2. `SyncStorage.load()` reads every row into memory, and the IndexedDB adapter
   uses `getAll()`. This is fine for the lab, but unproven for large libraries.
3. Change notification is per table. Any change to `media` re-runs every query
   that reads `media`, so a like can re-render every visible list.
4. `useSyncQuery` lives in the sync-lab, not in a shared package usable by both
   apps.
5. No account lifecycle: per-user storage namespaces, wipe on sign-out, account
   switching, reaction to the 4001 unauthorized close.
6. No primitive for remote-only data, write-only events (listens) or ephemeral
   state.
7. No shared bootstrap screen, rejection UX or diagnostics.

## 4. Target architecture

```mermaid
flowchart TB
    subgraph Apps
        Web["apps/web (Next)"]
        Mobile["apps/mobile (Expo: PWA + APK)"]
    end
    subgraph UI["packages/ui · headless"]
        Hooks["useLibrary · usePlaylist · useLiked · useSettings · useQueue …"]
    end
    subgraph Shared["packages/shared"]
        Domain["lib/sync/domain: tables · mutations · selectors · commands"]
        Engine["lib/sync/engine: SyncClient · SyncStore · RemoteQuery · Outbox"]
    end
    subgraph Platform
        IDB["platform-browser: IndexedDB storage"]
        SQL["apps/mobile/platform: SQLite storage (native)"]
    end
    subgraph Backend
        SyncWS["/sync/v1 · durable state"]
        LiveWS["/ws · live only: playback, presence, progress"]
        REST["REST · auth, binary, provider queries, admin"]
        Sources["Sync sources + @sync_mutation handlers"]
        Log[("core tables → triggers → sync.change")]
    end
    Web --> Hooks
    Mobile --> Hooks
    Hooks --> Domain --> Engine
    Engine --> IDB
    Engine --> SQL
    Engine <--> SyncWS
    Engine --> REST
    Web <--> LiveWS
    Mobile <--> LiveWS
    SyncWS --> Sources --> Log
    REST --> Log
```

### 4.1 Rules for data flow

These become part of `AGENTS.md` when slice S0 lands, and a lint rule enforces
the first one.

1. **UI never calls the network.** Components and screen hooks read from domain
   selectors (synced data), `RemoteQuery` (remote-only data) or live atoms
   (ephemeral data). `Http` is imported only by `packages/shared/src/lib/sync`,
   the domain command layer and platform adapters.
2. **Every write to user-owned state is a named mutation** defined once in the
   domain package. It has an optimistic `apply` on the client and a
   `@sync_mutation` handler on the server, and the two share the generated args
   DTO.
3. **Server mutation handlers only write `core` tables.** They never build or
   push rows; the change log delivers the result. A handler that returns non-OK
   rejects the mutation, and the client drops it and shows the rejection.
4. **One owner per piece of state.** Synced rows live only in `SyncStore`. Managers
   do not mirror them into atoms. A manager that only mirrored server state is
   deleted; one that coordinates a platform service (the player, Media Session,
   offline media) stays and reads from selectors.
5. **Ephemeral state is never written to the change log.** Playback position,
   presence, download percentage and listen-together state travel on `/ws`.
6. **Binary and credential operations stay on REST** (audio, images, uploads, zip
   export, password, login). Rows they create reach clients through the log.
7. **Every row and message is Zod-validated** at the boundary, using DTOs
   generated from the backend's Pydantic models.

### 4.2 Classes of data

| Class             | Storage                                    | Read path                                      | Write path                           | Examples                                                                                                |
| ----------------- | ------------------------------------------ | ---------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Synced user state | `SyncStore`, persisted                     | Selectors, synchronous                         | Optimistic mutation                  | Library, playlists, likes, settings, pins, bookmarks, queue contents, downloads, notifications, friends |
| Cached catalog    | `SyncStore`, kept while referenced         | Selectors after `subscribe`                    | Server only (or a metadata mutation) | Songs, albums, artists, videos, stations reached from user data or opened on demand                     |
| Live              | In-memory atoms                            | `/ws` message → atom                           | `/ws` message                        | Playback ownership and position, presence, download percentage, listen together                         |
| Remote query      | `RemoteQuery` cache, persisted per account | Cached value, then refreshed in the background | None (read only)                     | Provider search, recommendations, stats, featured mixes, artist pages, lyrics, radio browsing           |
| Write-only events | Outbox, persisted                          | —                                              | Batched outbox flush                 | Listens, listen intervals, skips, seeks, clicks                                                         |

### 4.3 Package layout

```
packages/shared/src/lib/sync/
├── engine/              # SyncClient, SyncStore, RemoteQuery, memory storage, define* helpers
└── domain/
    ├── tables/          # one file per client table: schema + references + indexes
    ├── mutations/       # one file per feature: optimistic apply for each mutation
    ├── selectors/       # pure reads over SyncStore: getPlaylist, getLibraryItems, …
    ├── commands/        # the API UI calls: playlistCommands.rename(client, id, name) → client.mutate(...)
    ├── rockitSyncSchema.ts  # schema version and the list of tables
    └── syncPublicId.ts
packages/shared/src/models/{interfaces,types}/syncEngine.ts  # engine types
packages/ui/src/headless/sync/   # SyncProvider, useSyncQuery, useRemoteQuery, feature hooks
packages/platform-browser/src/sync/  # IndexedDB storage, browser socket and lifecycle adapters
apps/mobile/platform/sync.native.ts  # SQLite storage, AppState resume, network adapter
```

The domain lives under `lib/sync/` rather than a new top-level `sync/` folder:
every app already maps `@/lib/*` to the shared package, while a new `@/sync/*`
alias would have to be added to each app, test and bundler configuration, and
mobile's catch-all `@/*` would otherwise resolve it inside the app.

Types and enums follow the existing rule: they live in `models/` directories.

### 4.4 Remote queries

`RemoteQuery` is the only way to read data that cannot be synced. It is keyed by
account and query, persisted next to the sync data, validated with Zod, and
returns the cached value synchronously before revalidating. A query can name sync
tables that invalidate it; for example, the "recent mix" featured playlist is
invalidated when the outbox flushes listens. This replaces every `useFetch`, the
fetch-on-mount hooks in mobile and the refresh-on-event logic in web managers.

Provider search adds debouncing, cancelling of outdated requests, and local
library results shown immediately while provider results load.

## 5. Mapping every feature

"Replaces" lists what the slice deletes.

| Domain                                                                    | Class                                           | Client table(s) / primitive                                                                                                                      | Mutations / operations                                                                                                                                                     | Replaces                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library                                                                   | Synced                                          | `library` (exists)                                                                                                                               | `library.add`, `library.remove`                                                                                                                                            | `library_media_added/removed` WS, `libraryManager`, mobile `useLibraryData`                                                                                                                                                                                      |
| Playlists                                                                 | Synced                                          | `collections`, `media` (exist)                                                                                                                   | create, rename, delete, addMedia, removeMedia, reorder, setDisabled, addContributor, removeContributor, setImage (image uploaded via REST, then the mutation points to it) | `playlist_created/renamed/deleted`, `media_added/removed_to_playlist` WS, `playlistManager`, `albumManager`                                                                                                                                                      |
| Albums, songs, artists, videos                                            | Cached catalog                                  | `collections`, `media`, `albums`, `artists`                                                                                                      | —                                                                                                                                                                          | `/media/album`, `/media/song`, `/media/{id}` fetches in managers and mobile `useMedia`                                                                                                                                                                           |
| Liked media                                                               | Synced                                          | `likes`                                                                                                                                          | `like.add`, `like.remove`                                                                                                                                                  | `/user/liked-media`, `/user/like/*`, `mediaManager` like state                                                                                                                                                                                                   |
| User settings                                                             | Synced                                          | `settings` (one row)                                                                                                                             | lang, theme, crossfade, volume, repeat mode, random queue, loudness normalization, download settings, heatmap visibility                                                   | `/user/*` setters, `userManager` / `baseUserManager` mirrored atoms                                                                                                                                                                                              |
| Profile, password, avatar                                                 | REST                                            | `settings` / `profile` row reflects the result                                                                                                   | —                                                                                                                                                                          | Kept; mobile and web read the profile from sync                                                                                                                                                                                                                  |
| Navigation pins                                                           | Synced                                          | `pins`                                                                                                                                           | pin, unpin, reorder                                                                                                                                                        | `navigation_pins_changed` WS, `navigationPinsManager` fetches                                                                                                                                                                                                    |
| Bookmarks                                                                 | Synced                                          | `bookmarks`                                                                                                                                      | add, update, remove                                                                                                                                                        | `/bookmark/*`, both `bookmarkManager` fetch paths                                                                                                                                                                                                                |
| Library song search                                                       | Local                                           | selector over `library` + `collections` + `media`                                                                                                | —                                                                                                                                                                          | `/user/library/songs/search`, `usePagedSearch` for the library                                                                                                                                                                                                   |
| Queue generation                                                          | Local                                           | Selectors over `collections`, `media`, `likes`, `bookmarks` (`queueSelectors.ts`); featured lists the server computes read their cached song ids | —                                                                                                                                                                          | `POST /media/collection/{id}/queue`, `POST /featured/{id}/queue` and the `/playable` fan-out when a list is started, added to the queue or played from the library (kept as a fallback for lists not on the device, and for clients from before the sync engine) |
| Queue contents                                                            | Synced                                          | `queue` (items + queue type)                                                                                                                     | set, insert, move, remove, setType                                                                                                                                         | `current_queue`, `queue_type` WS; queue loading in `baseQueueManager`                                                                                                                                                                                            |
| Playback                                                                  | Live                                            | `/ws` (protocol in `docs/backend/playback-synchronization.md`, unchanged)                                                                        | —                                                                                                                                                                          | Nothing; the playback socket keeps its ownership model                                                                                                                                                                                                           |
| Downloads                                                                 | Synced + live                                   | `downloads`, `download_groups` + `/ws` progress                                                                                                  | start, retry, cancel, delete, markSeen                                                                                                                                     | `/downloader/downloads` polling, mobile `useDownloads`, `downloaderManager` list state                                                                                                                                                                           |
| Notifications                                                             | Synced                                          | `notifications`                                                                                                                                  | markRead, markAllRead                                                                                                                                                      | `notifications_changed`, `notification_state` WS, inbox fetches                                                                                                                                                                                                  |
| Friends, requests, blocks, shares                                         | Synced                                          | `friends`, `friend_requests`, `shares`                                                                                                           | request, accept, reject, remove, block, unblock, share, markShareSeen, deleteShare                                                                                         | `social_changed` WS, `friendManager` / `sharingManager` fetches                                                                                                                                                                                                  |
| Presence, online users                                                    | Live                                            | `/ws`                                                                                                                                            | —                                                                                                                                                                          | Kept                                                                                                                                                                                                                                                             |
| Friend activity, stats, levels, leaderboard, vibe                         | Remote query                                    | `RemoteQuery`                                                                                                                                    | —                                                                                                                                                                          | `friend_activity` WS becomes an invalidation signal                                                                                                                                                                                                              |
| Listen together                                                           | Live                                            | `/ws`                                                                                                                                            | invite/join/leave stay REST commands                                                                                                                                       | Kept                                                                                                                                                                                                                                                             |
| Listening events                                                          | Write-only                                      | Outbox → `listen.record` batch                                                                                                                   | —                                                                                                                                                                          | `media_listened` WS as a data carrier; listen POSTs                                                                                                                                                                                                              |
| Recently played                                                           | Synced                                          | `recent` (last N items)                                                                                                                          | Written by the server from listens                                                                                                                                         | Home "recently played" fetch                                                                                                                                                                                                                                     |
| Home, stats, featured mixes, year recap, heatmap, streak, recommendations | Remote query                                    | `RemoteQuery`, invalidated by the outbox                                                                                                         | —                                                                                                                                                                          | `/stats/*`, `/featured/*`, `/recommendation/*` fetches in pages, managers and mobile hooks                                                                                                                                                                       |
| Artist page, related songs, lyrics, audio bounds                          | Remote query (bounds move into the `media` row) | `RemoteQuery`                                                                                                                                    | Lyrics correction and metadata edits as mutations on catalog rows                                                                                                          | Direct fetches in `ArtistScreen`, `PlayerLyrics`, `PlayerRelated`                                                                                                                                                                                                |
| Provider search, URL match, radio browsing                                | Remote query                                    | `RemoteQuery`                                                                                                                                    | `url.add` stays REST (it starts server work)                                                                                                                               | `searchManager` fetches, mobile `useSearch`                                                                                                                                                                                                                      |
| Vocabulary                                                                | Static                                          | Versioned bundle cached per language                                                                                                             | —                                                                                                                                                                          | Fetch-on-start in `vocabularyManager`                                                                                                                                                                                                                            |
| Auth, admin, builds, version, uploads, zip export, images, audio          | REST                                            | —                                                                                                                                                | —                                                                                                                                                                          | Out of scope; unchanged                                                                                                                                                                                                                                          |

## 6. Phase 1 — finish the engine

Nothing in the apps changes in this phase. Every item is covered by tests before
Phase 3 starts. The sync-lab proved the engine's first items and is no longer
maintained: it is not updated for new engine features, and nothing below
depends on it.

### 6.1 Storage

- **APK:** a SQLite adapter (`expo-sqlite`) with the same `SyncStorage`
  interface: one rows table keyed by `(table, key)`, a state table, and
  incremental writes in one transaction per batch.
- **Browser:** harden the IndexedDB adapter. Write incrementally (never rewrite
  everything), keep one database per account, request
  `navigator.storage.persist()`, and detect eviction on iOS by finding storage
  empty while a cursor is expected. Eviction re-bootstraps instead of failing.
- Keep the storage write chain ordered after the in-memory apply, so a crash
  loses at most the unflushed tail, which catch-up then replays.

### 6.2 Scale and render granularity

- Add a fixture of 50,000 songs, 3,000 albums and 300 playlists (some with 5,000
  entries) to the backend tests and the sync-lab.
- Measure bootstrap time, memory use, cold-start load time and query time on
  the three target platforms. Set budgets from the measurements.
- Replace per-table versions with **row-level change sets**: each applied batch
  publishes the `(table, key)` pairs it touched. A query declares which rows or
  indexes it reads, and re-runs only when one of them changes.
- Add **secondary indexes** declared on table definitions (entries by
  collection, library by type, media by album). Selectors read indexes and never
  scan a table.
- If the in-memory model exceeds its budget at the fixture size, page `media`
  rows from storage on demand and keep only indexes plus visible rows in memory.
  Decide this from the measurements, not up front.
- The browser adapter keeps its base as chunks of 1,000 rows stored as JSON,
  with later changes as one record each on top, folded in once they pass
  2,000. Reading one record per row made the cold start eight times over budget.

### 6.3 Shared React bindings

- Move `SyncProvider`, `useSyncQuery` (rebuilt on `useSyncExternalStore`) and
  `useViewer` into `packages/ui/src/headless/sync`, so Next, React Native Web and
  React Native share one implementation.
- `SyncProvider` keeps its context providers mounted whatever its state and
  holds null in them until the viewer's client exists. An app passes its own
  tree as `fallback` to render it without data on the server and before the
  client starts; the switch to `children` then remounts nothing.
- Selectors return structurally shared results, so an unchanged row keeps its
  identity and memoized rows do not re-render.

### 6.4 Account lifecycle

- One storage namespace per user public id.
- Sign-out stops the client, wipes that namespace and clears `RemoteQuery` and
  the outbox.
- A 4001 close from the server signs the user out on every platform. The
  shared `SyncProvider` wipes the account and then calls its `onUnauthorized`
  prop, where the app ends its session. An explicit sign-out calls
  `useSyncSignOut()` before ending the session with the server. The web app
  wipes after the server confirms the sign-out instead (`useSignOut`), so a
  failed sign-out leaves the still signed-in user their data.
- Caches kept beside the client register a wipe with `SyncClient.onReset`.
- Account switching starts a new client; nothing from the previous account is
  ever shown.

### 6.5 Protocol and schema evolution

- Keep `SCHEMA_VERSION` global. A mismatch re-bootstraps, which is correct but
  costs a progress bar, so changes to row shapes are batched into releases.
- The server accepts the previous protocol version for one release, so the APK
  (which updates later than the web) keeps working during a deploy. Older
  versions are refused with close code `4400` and `SYNC_PROTOCOL_UNSUPPORTED`;
  the client then reports `unsupported` and stops reconnecting.
- Document the deploy order: backend, then web and PWA, then the APK.
- Clients from before the sync engine (the `develop` web app, PWA and installed
  APKs) keep working against the new backend until S12. A slice that moves a
  feature onto the engine keeps that feature's REST routes and durable `/ws`
  messages; it does not delete them. The library and playlist messages are made
  from the change log by `core/framework/sync/legacyMessages.py`, so writes from
  REST routes, sync mutations, downloads and imports all reach old clients.

### 6.6 New primitives

- **`RemoteQuery`** as described in §4.4. `RemoteQueryClient` holds one
  account's cache in memory, LRU-bounded and persisted through the account's
  `SyncStorage` (`loadCache` / `writeCache`, kept apart from the rows, so a
  bootstrap keeps it and `clear` wipes it). `SyncClient.onServerChanges`
  invalidates queries by table; optimistic changes do not count.
  `SyncProvider` builds one per account and `useRemoteQuery` reads it.
- **Outbox**: persisted, batched, idempotent by event id, flushed on connect, at
  an interval (30 s) and on going to the background. An event is declared
  with `defineSyncEvent` and recorded with `client.mutate`. It travels the
  pending-mutation path: stored with the pending mutations, run once on the
  server through the same `@sync_mutation` handlers and `sync.applied_mutation`
  claim, and its optional `apply` updates only local derived rows (for example
  `recent`) until the server's rows arrive. A refused event is dropped without
  a rejection. `SyncProvider` flushes on its `subscribeToBackground` and
  `subscribeToResume` adapters.
- **Rejections**: the `rejections` atom drives `SyncRejectionToast`, one
  react-native(-web) primitive for every platform. The server rejects with
  `SYNC_<CODE>`; the toast shows `SYNC_REJECTED_<CODE>`, or `SYNC_REJECTED`
  for codes without their own text.
- **Bootstrap screen**: `SyncBootstrapScreen` in `packages/ui` shows the
  `status.progress` of the first login, or the current step while there is no
  progress to show (connecting, offline, app too old, error).
- **The first sync gates the whole app.** The sync engine is the data layer of
  every feature, not of the library alone, so an app that renders before the
  copy is complete shows half-empty screens. `SyncBootstrapGate` renders the
  bootstrap screen _in place of_ the app whenever the device holds no complete
  copy: the first login, after the browser evicts storage, or when a schema
  change re-bootstraps. It stays out of the way while the device's copy is
  read (so returning users never see it) and while signed out. The screen
  speaks of setting up Rockit, never of one feature.

### 6.7 Diagnostics

- A development panel (modelled on the sync-lab `StatusBar`): phase, cursor,
  pending mutations, last round-trip time, rows per table.
- Backend logs and counters: bootstrap duration, catch-up size, mutation
  latency, rejections by name, log length. They are kept per process and
  served to admins at `GET /admin/sync/metrics`.

### 6.8 Tests that gate Phase 3

- Rebase convergence property test: random interleavings of local mutations,
  server changes, rejections and reconnects always end equal to server state.
- Two-client test: two `SyncClient`s against a running backend; a mutation on
  one appears on the other, including while one is offline and reconnects.
- Storage adapter contract tests run against memory, IndexedDB (fake-indexeddb)
  and SQLite.

## 7. Phase 2 — domain layer

- Move `rockitSync.ts` into `lib/sync/domain`, one file per table and per feature.
- Define every table and mutation from §5, with server handlers and generated
  DTOs, before wiring any UI. Each handler gets an integration test that checks
  the rows the log produces.
- Each new source registers in `core/framework/sync/features/<feature>/`, or in
  its provider package. Sources stay small: one feature, explicit
  `watched_tables`.
- Cross-user rows (friends, shares, playlist contributors) must answer "which
  users does this change concern" in `changes_async` without a query per user.
  Design and test this with the friends source, the first source where one
  change concerns several users.

Phase 2 can run alongside the first slices: a table and its mutations only need
to exist before the slice that uses them.

## 8. Phase 3 — move the apps, one slice at a time

### 8.1 Definition of done for every slice

A slice is one pull request (or a small stack) from a branch off
`refactor/sync-engine`. It is done when:

1. The backend source and mutations exist, have integration tests and have
   generated DTOs.
2. The domain tables, mutations, selectors and commands exist, with unit tests.
3. Headless hooks in `packages/ui` serve both apps.
4. Web, the PWA and the APK use them. The APK is checked on a device, not only in
   the browser.
5. **The old path is gone:** the manager code, `Http` methods, WebSocket message
   types, mobile fetch hooks and any REST route no other client uses.
6. The two-client test covers the slice's mutations, including offline.
7. The §2 budgets are met for the slice's screens on all three platforms.
8. The docs for the feature are updated.

### 8.2 Order

| Slice                             | Contents                                                                                                                                                        | Why here                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **S0 Shell**                      | `SyncProvider` in both apps, storage adapters, account lifecycle, bootstrap screen, diagnostics panel, lint rule (enforced in migrated folders)                 | Everything else plugs into it; no feature changes yet        |
| **S1 Library and playlists**      | Library page, sidebar playlists, playlist page, album page, add to playlist, drag and drop, the remaining playlist mutations                                    | Already proven in the lab; the largest share of daily use    |
| **S2 Likes**                      | Like buttons everywhere, the liked playlist                                                                                                                     | Small; touches many screens, which tests row-level rendering |
| **S3 Settings**                   | Settings screen, player preferences                                                                                                                             | Removes the mirrored atoms in `userManager`                  |
| **S4 Pins and bookmarks**         | Navigation pins, bookmarks                                                                                                                                      | Small, self-contained                                        |
| **S5 Local library search**       | Library search screens                                                                                                                                          | Deletes a REST route and the server-side search path         |
| **S6 Queue**                      | Queue contents and type through sync; playback stays on `/ws`                                                                                                   | Needs S1; must be coordinated with the playback protocol     |
| **S7 Downloads**                  | Download list, actions, live progress                                                                                                                           | First slice combining synced rows and live state             |
| **S8 Notifications**              | Inbox, read state                                                                                                                                               | Small                                                        |
| **S9 Social**                     | Friends, requests, blocks, shares, presence                                                                                                                     | First cross-user source                                      |
| **S10 Listens and derived views** | Outbox, `recent`, home, stats, featured mixes, recap, heatmap, streak, recommendations                                                                          | Introduces `RemoteQuery` invalidation                        |
| **S11 Catalog and search**        | Artist page, lyrics, related songs, provider search, radio; prefetch on hover (desktop) and when a row is visible (mobile)                                      | Remote-only data, made to feel instant                       |
| **S12 Cleanup**                   | Lint rule everywhere; durable messages removed from `/ws`; unused REST routes removed; Next `(app)/page.tsx` server fetch removed; old `useFetch` hooks deleted | Ends the migration                                           |

`apps/sync-lab` is no longer maintained. It still builds, but new engine
features are tested in the engine's own test suites and in the apps.

## 9. Platform notes

**Next desktop.** Screens that read only synced data are _device routes_, listed
in `apps/web/lib/device/deviceRoutes.ts` and rendered by `DeviceScreens`. Moving
a screen to the device means adding it to both; it needs no server page of its
own beyond metadata and the signed-out view.

- _Opening a URL._ The service worker answers every device route with one stored
  document, `/app-shell`, if someone is signed in on this device. It is fetched
  without cookies, so it holds no personal data, and is replaced on every build.
  `DeviceBoot` reads the last session, language, theme, queue and pins, and
  `DeviceFirstFrame` mounts the app once the synced copy is in memory. All of it
  is provisional: the session, queue, pins and vocabulary are then loaded again.
- _Moving inside the app._ `AppLink` and `useNavigate` open device routes with
  `history.pushState`, without a server request. Use them instead of `next/link`
  and `router.push`.
- _Everything else_ (first visits, signed-out visitors, link previews, screens
  not moved yet) is still rendered by the server.

The first frame holds only what is on screen. Keep it that way:

- `VisibleFirst` draws the items of a long list that are on screen, in their final
  place, and the others right after the paint.
- `afterFirstPaint` starts what the first frame does not show: the connection, the
  vocabulary refresh and the closed player panel.
- `ContextMenuBody` creates a menu's contents when it is first opened.
- Generated schemas are lazy, so only the ones in use are built.

Measured with a real account (3,090 rows, 2.1 MB; headless Chromium without a GPU
on a shared 4-core server): reading and parsing the whole copy takes about 15 ms,
so screens need no smaller first read. First paint is about 0.38 s for the library
(0.52 s before the rules above) and 0.45 s for a 648-song playlist (0.56 s), without
skeletons; moving between them takes 50-140 ms. The paint is still over the 300 ms
budget (§2). What is left is spread out: about 2 MB of JavaScript (55 ms to
evaluate), rendering the frame of the app, and drawing the frame itself.

**iOS PWA (React Native Web).** IndexedDB can be evicted by iOS. Request
persistent storage, detect eviction and re-bootstrap. The service worker keeps
caching only the public shell. Sync data lives in IndexedDB and is never cached
through the service worker.

**Android APK.** SQLite storage. `subscribeToResume` calls `reconnectNow()` and
flushes the outbox. The network adapter pauses reconnect attempts while offline.
Bluetooth autoplay and the native player read the queue from selectors, so they
work without a connection.

## 10. Branches and releases

- Every slice branches from `refactor/sync-engine` and opens a pull request into
  it. Nothing is committed to `refactor/sync-engine` directly.
- Before any work on the branch, merge `develop` into `refactor/sync-engine` if
  it is behind, so the apps underneath do not drift.
- Land `refactor/sync-engine` into `develop` after S1, then after each slice.
  Each slice is complete and leaves no old path behind, so no feature flags are
  needed.

## 11. Risks and open decisions

| Risk                                                      | Mitigation                                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Memory and bootstrap time for large libraries             | Measured in §6.2 before any app work; paging is the fallback                                              |
| iOS evicts IndexedDB                                      | Persistent storage request; eviction detection; re-bootstrap                                              |
| Queue edits are frequent and bloat the change log         | Measure log growth in S6; coalesce queue edits into one row per queue if needed                           |
| A catalog change (an album rename) fans out to many users | `changes_async` resolves affected users with one indexed query; measure in S1                             |
| The APK lags behind backend deploys                       | One release of protocol backward compatibility (§6.5)                                                     |
| Optimistic apply differs from the server handler          | Integration tests compare the client's optimistic rows with the rows the log delivers, for every mutation |

Open decisions, to settle in the slice where they come up:

1. Whether the queue syncs as rows or as one document (S6).
2. Whether `recent` is written by triggers or by the outbox handler (S10).
3. Whether the playback socket eventually moves onto `/sync/v1` as a live lane.
   It stays separate for now, as approved.

## 12. Task checklist

Every item is small enough for one commit. A slice's items ship together in that
slice's pull request, and the pull request ticks them here. Items already done on
`refactor/sync-engine` are ticked.

Each slice in §12.4 to §12.16 also ends with the definition of done in §8.1. Its
verification items are listed so that none is skipped.

### 12.1 Groundwork already done

- [x] Change log: `sync.change`, commit sequence, triggers, `NOTIFY rockit_sync`
- [x] `sync.applied_mutation` idempotency table
- [x] Change log pruning (30 days) and re-bootstrap for cursors older than the log
- [x] `/sync/v1` WebSocket controller, hello/welcome, bootstrap, catch-up, live changes
- [x] `SyncSource` interface and `register_sync_source` / `@sync_mutation` registry
- [x] `MediaSyncSource` with the `library`, `collections` and `media` tables
- [x] Mutations `playlist.create`, `playlist.rename`, `playlist.addMedia`, `playlist.removeMedia`
- [x] `SyncClient` with optimistic mutations rebased on confirmed state
- [x] `SyncStore`, memory storage and IndexedDB storage
- [x] Local library search (`syncSearch.ts`)
- [x] Backend integration tests for the connection and the engine
- [x] Client unit tests with a fake socket
- [x] `apps/sync-lab`: login, library, playlist, album, search, add to playlist

### 12.2 Phase 1 — engine

**Storage**

- [x] Write a storage adapter contract test suite that any `SyncStorage` must pass
- [x] Run the contract suite against `memorySyncStorage`
- [x] Run the contract suite against the IndexedDB adapter (fake-indexeddb)
- [x] Change the IndexedDB adapter to write only touched rows, never the whole set
- [x] Name the IndexedDB database per user public id
- [x] Call `navigator.storage.persist()` on start and record the result in diagnostics
- [x] Detect eviction (storage empty while a cursor was expected) and re-bootstrap
- [x] Add `expo-sqlite` to `apps/mobile`
- [x] Write the SQLite `SyncStorage` adapter in `apps/mobile/platform/sync.native.ts`
- [x] Use one transaction per write batch in the SQLite adapter
- [x] Run the contract suite against the SQLite adapter
- [x] Prove that storage writes stay ordered after the in-memory apply (crash test: kill mid-batch, restart, catch up)

**Scale and render granularity**

- [x] Build the large-library fixture: 50,000 songs, 3,000 albums, 300 playlists, some with 5,000 entries
- [x] Load the fixture in backend tests and in the sync-lab
- [ ] Measure bootstrap time on desktop Chrome, the iPhone PWA and the APK (desktop-class Chromium done, see `large-library-fixture.md`; phones pending)
- [ ] Measure memory use after bootstrap on the three platforms (desktop-class Chromium done; phones pending)
- [ ] Measure cold-start load time from storage on the three platforms (desktop-class Chromium done; phones pending)
- [ ] Record the budgets derived from the measurements in §2 (desktop-class Chromium measurements are recorded there; the phone columns wait for the device runs)
- [x] Publish touched `(table, key)` pairs from every applied batch instead of per-table versions
- [x] Let a query declare the rows and indexes it reads, and re-run only when one is touched
- [x] Add secondary index declarations to table definitions
- [x] Maintain indexes in `SyncStore` on confirm, rebase and delete
- [x] Index collection entries by collection (entries live inside the collection row, so the index added is the reverse: `collections.byEntry`)
- [x] Index library rows by media type
- [x] Index media by album
- [x] Return structurally shared results from selectors so unchanged rows keep their identity
- [ ] Re-measure; if memory exceeds its budget, implement paging of `media` rows from storage (re-measured on desktop after the chunked storage: 77 MB, paging not indicated; phones pending)
- [ ] Bring the IndexedDB cold start within budget (the base is now stored in chunks of 1,000 JSON rows: 2.1 s → 0.53 s, and persisting a bootstrap 6.9 s → 1.3 s; normalized catalog rows (§12.3) then cut the rows from 79 MB to 44 MB and cold start to about 0.41 s on a dump of the same shape, see `large-library-fixture.md`; still over 300 ms, mostly collection and library rows)
- [x] Speed up the server bootstrap build: about 25 s for the fixture, 75 ms per 200-row batch (now about 11.5 s: songs grouped by album, array lookups, 500-row batches built two ahead, and the start-up heap frozen out of garbage collection; see `large-library-fixture.md`)

**Shared React bindings**

- [x] Create `packages/ui/src/headless/sync`
- [x] Move `SyncProvider` there, with injected storage, socket and lifecycle adapters
- [x] Rebuild `useSyncQuery` on `useSyncExternalStore`
- [x] Move `useViewer` and `useSyncClient` there
- [x] Switch the sync-lab to the shared bindings and delete its copies
- [ ] Check the bindings under React Native (a test screen in the APK) (Jest with the React Native preset passes; the APK screen is still to do)

**Account lifecycle**

- [x] Stop the client and wipe its storage namespace on sign-out
- [x] Clear the `RemoteQuery` cache and the outbox on sign-out (the outbox lives in the pending mutations that `reset` empties; `RemoteQueryClient` registers with `SyncClient.onReset`)
- [x] Sign out on a 4001 close on web (in the shared `SyncProvider`; the web app gets it when S0 mounts the provider)
- [x] Sign out on a 4001 close on mobile (PWA and APK) (same provider, tested under the React Native Jest preset; on-device checks are part of the S0 verification)
- [x] Start a fresh client on account switch; test that no row of the previous account is ever rendered

**Protocol and schema evolution**

- [x] Accept the previous protocol version for one release on the server
- [x] Test a client on protocol N-1 against a server on N
- [x] Document the deploy order (backend → web and PWA → APK) in `docs/frontend/deployment.md`
- [x] Document how to bump `SCHEMA_VERSION` and its client constant together
- [x] Bootstrap a client on an older schema once, not on every connection (the client sends the server schema its rows arrived in, not its built-in one)

**New primitives**

- [x] `RemoteQuery`: keyed by account and query, Zod-validated
- [x] `RemoteQuery`: return the cached value synchronously, then revalidate
- [x] `RemoteQuery`: persist the cache through the same storage adapter
- [x] `RemoteQuery`: invalidate by named sync tables
- [x] `RemoteQuery`: cancel outdated requests
- [x] `useRemoteQuery` in `packages/ui/src/headless/sync`
- [x] Outbox: persisted events with ids, idempotent on the server (the existing `sync.applied_mutation` claim; no backend change)
- [x] Outbox: flush on connect, at an interval and on going to the background (the apps wire `subscribeToBackground` in S0)
- [x] Outbox: allow a local `apply` that updates derived rows
- [x] Rejections: vocabulary keys `SYNC_REJECTED_*` in `Vocabulary.xlsx`
- [x] Rejections: one shared toast per platform driven by the `rejections` atom (`SyncRejectionToast`; S0 mounts it)
- [x] Bootstrap screen presenter in `packages/ui` showing `status.progress` (`SyncBootstrapScreen`; S0 mounts it)

**Diagnostics**

- [x] Shared development panel (phase, cursor, pending mutations, round-trip time, rows per table) (`SyncDiagnosticsPanel` and `useSyncDiagnostics`; S0 mounts it in development builds)
- [x] Backend metrics: bootstrap duration, catch-up size, mutation latency, rejections by name, log length (`SyncMetrics`, logged and served at the admin-only `GET /admin/sync/metrics`)

**Tests that gate Phase 3**

- [x] Rebase convergence property test (random mutations, server changes, rejections, reconnects) (`syncConvergence.test.ts`: 300 seeds against a model server)
- [x] Two-client test against a running backend: a mutation reaches the other client (`test_sync_two_clients.py` serves `/sync/v1` and runs `tests/frontend/sync/twoClients.ts` in Node)
- [x] Same test with one context offline, then reconnecting (it found and fixed a restart that dropped mutations made while stopped)
- [x] Test that compares each mutation's optimistic rows with the rows the log delivers (create, rename, addMedia and removeMedia, in the two-client test)

### 12.3 Phase 2 — domain layer foundation

- [x] Create `packages/shared/src/lib/sync/engine` and move the engine into it (see §4.3 for why it stays under `lib/`)
- [x] Create `packages/shared/src/lib/sync/domain/{tables,mutations,selectors,commands}` (`playlistCommands` is the first command module)
- [x] Split `rockitSync.ts` into one file per table and one per feature
- [x] Move sync types to `models/` directories, as the repository rules require
- [x] Update imports in the tests (and the sync-lab only as far as it must still build); delete the old paths
- [ ] Normalize catalog rows: songs point to album and `artists` rows instead of embedding them (bumps `SCHEMA_VERSION`), then re-measure the IndexedDB cold start against its 300 ms budget (§12.2) (done: `albums` and `artists` tables, schema 3, `selectPlayable` rebuilds the API shape; measured on a dump written from the fixture's values, 0.55 s → 0.41 s; the first library read after a start costs about 60 ms more. Still to do: re-measure with the backend test's real dump, and run the PostgreSQL integration tests, which could not run here)

### 12.4 S0 — shell

- [x] Mount the shared `SyncProvider` in the web app layout (`WebSyncProvider`; the session now carries the user's `publicId`, which names the account's storage)
- [x] Mount it in the mobile root layout (PWA and APK) (`MobileSyncProvider` in the `(app)` layout once the session is known; the APK's socket reads the session cookie first through a `DeferredSyncSocket`)
- [x] Wire the IndexedDB adapter for web and PWA (web in `webSyncAdapters`; the PWA in `platform/sync.web.ts`)
- [x] Wire the SQLite adapter for the APK (`platform/sync.native.ts`)
- [x] Pass the platform `subscribeToResume` adapter (the provider reconnects and flushes the outbox on it) (web and PWA: page shown again or back online; APK: app active again or the network back)
- [x] Pass a `subscribeToBackground` adapter on web, the PWA and the APK, so the outbox flushes before suspension (web and PWA: page hidden or unloaded; APK: app in the background)
- [ ] Wire the network adapter to pause reconnects while offline on the APK (the APK reconnects as soon as the network is back; pausing the backoff while offline needs an engine hook that does not exist yet)
- [x] Show the bootstrap screen on first login on web (`SyncBootstrapGate` in `WebSyncProvider` renders it full screen in place of the whole app until the copy is complete; hidden while the device's copy is read, so returning users never see it)
- [x] Show the bootstrap screen on first login on mobile (`SyncBootstrapGate` in `MobileSyncProvider`, around the tabs and the player)
- [x] Mount the rejection toast on web and mobile (mobile: above the tab bar and the mini player)
- [x] Mount the development panel behind a dev setting on web and mobile (development builds; web with `localStorage["rockit:sync-diagnostics"] = "on"`, mobile with `EXPO_PUBLIC_SYNC_DIAGNOSTICS=on`)
- [x] Add the ESLint rule banning `Http` imports in UI code, enforced in migrated folders (web: `SYNC_MIGRATED` in `apps/web/eslint.config.mjs`)
- [x] Add the data-flow rules (§4.1) to `AGENTS.md`, `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md`
- [ ] Verify: login → bootstrap → data present on all three platforms; sign-out wipes it (mobile sign-out wipes the copy once the server ends the session; not yet run in a browser or on a device)

### 12.5 S1 — library and playlists

**Backend**

- [x] `playlist.delete` mutation and handler test (also removes the playlist from libraries and other playlists; the media source now sends a delete for collections removed from core, which clients kept before)
- [x] `playlist.reorder` mutation and handler test (moves an entry before another entry, or to the end: a neighbor keeps its meaning across rebases and per-user disabled entries, where an index would not)
- [x] `playlist.setDisabled` mutation and handler test
- [x] `playlist.addContributor` mutation and handler test
- [x] `playlist.removeContributor` mutation and handler test
- [x] ~~`playlist.setImage` mutation~~ Dropped: the REST upload and generate endpoints write `core.playlist.image_id`, and the change log delivers the new image to every client; a mutation pointing at an uploaded image would add a second write for nothing
- [x] `library.add` mutation and handler test
- [x] `library.remove` mutation and handler test
- [x] Measure the fan-out of a catalog change (album rename) and keep it to one indexed query (`test_sync_fan_out.py`: with 30 users and one holder, every other connection read its whole library and graph, 2 queries, 485 ms in all; `SyncAccess.holds_any_async` now walks up from the changed media by index and stops them after 1 query, about 140 ms in all; the test also checks the plan uses `ix_core_playlist_media_media`)
- [x] Generate DTOs for the new mutation args
- [x] Apply a connection's mutations in order, and lock the playlist row in playlist edits (found here: the controller ran mutations concurrently, so a burst such as create-then-add, or an outbox resent after a reconnect, could be rejected)

**Domain**

- [x] Optimistic `apply` for each new mutation (`setDisabled` with `disabled: false` is not optimistic: the row holds no disabled entries to restore, so the server's row brings it back)
- [x] Commands `playlists.*` and `library.*` (`playlistCommands`, `libraryCommands`)
- [x] Selectors: library items by type, playlist with entries, album with tracks, user playlists for the sidebar (`selectLibraryItems` for `useLibrary`; `selectCollection` for albums and playlists with their entries in order, read by `useCollection` and `SyncCollectionPager`; `selectLibraryPlaylists` for `useLibraryPlaylists`)

**Web**

- [x] Library page reads selectors (the server sends only the frame; top albums are a `RemoteQuery`; the offline route renders from the synced copy, so the offline library snapshot is gone)
- [x] Sidebar playlists read selectors (web has no sidebar list; the library playlists that the context menu, the download card and library drag and drop offer come from `useLibraryPlaylists`, and `playlistManager` no longer fetches or holds them)
- [x] Playlist page reads selectors and subscribes to non-owned playlists (`SyncCollectionClient`; `useCollection` subscribes while a collection outside the library is open, and the rows stay cached afterwards; the list, nested lists and in-list search page through `SyncCollectionPager` from the synced copy; `generateMetadata` still asks the server for link previews)
- [x] Album page reads selectors and subscribes to the album (same component and hook as the playlist page)
- [x] Add-to-playlist menu uses commands (provider search results still go through REST, which adds them to Rockit first)
- [x] Library drag and drop uses `playlist.addMedia` (it never reordered; drops are checked against the synced playlists the viewer owns)
- [x] Playlist rename, delete, image, contributors and disabled entries use commands (web has rename, which uses its command, and image, which stays REST; it has no UI for delete, contributors or disabled entries)
- [x] Remove the server fetch from `(app)/page.tsx` for library data (it fetches none; home stats and recommendations move to `RemoteQuery` in S10)

**Mobile**

- [x] Library screen reads selectors (replaces `useLibraryData`; the radio screen's saved stations too)
- [x] Playlist screen reads selectors (`SyncCollectionScreen` with `useCollection` and `SyncCollectionPager`, as on web; featured lists keep the REST pager)
- [x] Album screen reads selectors (same screen)
- [x] `CollectionMenuTrigger` and add-to-playlist use commands (the menu opens from the synced row when the device holds it; the picker lists the synced library playlists; provider results still go through REST add-from-URL)
- [x] Playlist editing uses commands (remove from playlist, the similar-songs playlist and saving a station; mobile has no rename, delete, contributor or hidden-entry UI)

**Delete**

- [ ] `libraryManager`, `playlistManager`, `albumManager` (web) (their reads and writes are gone; what remains is REST add-from-URL for provider results, the image upload, offline membership of downloaded songs, and relaying the `/ws` messages that REST add-from-URL and downloads still send)
- [x] `useLibraryData` (mobile)
- [ ] WS messages `library_media_added`, `library_media_removed`, `playlist_created`, `playlist_renamed`, `playlist_deleted`, `media_added_to_playlist`, `media_removed_from_playlist` (enum, payload types, backend senders) (moved to S12 for clients from before the sync engine, §6.5: the backend sends all seven from the change log in `legacyMessages.py`, and no route sends them itself; the new clients' enum and payload types for five of them are deleted)
- [ ] Their `eventManager` events if nothing else uses them (`PlaylistRenamed`, `PlaylistDeleted` and `PlaylistCreated` are deleted; web views still read from REST refetch on the others, which the web now dispatches once the server's rows change)
- [ ] `Http` methods for playlist and library reads and writes no client uses (moved to S12: the methods came back with the routes, as they are generated from them; new clients do not call them)
- [ ] REST routes in `playlistController` that no client uses (keep image upload) (moved to S12: restored for clients from before the sync engine, §6.5, with the library add/remove, like/unlike and liked-list routes; the web downloader adds through commands now)

**Verify**

- [x] Two-client test: create, rename, add, remove, reorder, delete, library add/remove (plus setDisabled and contributors; each mutation's optimistic rows are compared with what the log delivers)
- [x] Offline edits replay on reconnect (an offline burst of create, adds and reorder, in the two-client test)
- [ ] §2 budgets on library, playlist and album screens on all three platforms
- [x] Update `docs/frontend/library-drag-drop.md`

### 12.6 S2 — likes

- [x] Backend `likes` source watching `user_liked_media` (`LikesSyncSource`, one row per liked media keyed by its public id; the media source adds liked media to its graph roots in the same query, so a liked song outside the library has its row on the device and follows catalog edits; a new client table, so `SCHEMA_VERSION` is now 2)
- [x] Mutations `like.add` and `like.remove` with handler tests (both take a list of media, so liking a whole album is one mutation; only songs, videos and stations can be liked; `test_sync_likes.py`, not run here: it needs `ROCKIT_TEST_DATABASE_URL`)
- [x] Domain table, mutations, selectors (`isLiked`, liked list) and commands (`likesTable`, `likeMutations`, `selectIsLiked`, `selectLikedMedia`, `selectCollectionLikes`, `likeCommands`; headless `useIsLiked`, `useLikedMedia`, `useCollectionLikeState`, `useLikeCommands`)
- [x] Web like buttons use commands and selectors (row, footer and PiP like buttons, the song and collection menus, friend activity; like-all on a featured list reads its songs through a `RemoteQuery`)
- [x] Web liked playlist page reads selectors (`SyncLikedClient`; the server sends only the frame)
- [x] Mobile like buttons use commands and selectors (player like button, song and collection menus)
- [x] Mobile liked playlist screen reads selectors (`SyncLikedScreen` lists `selectLikedMedia` through `SyncCollectionPager`; web search on the liked page is local too)
- [x] Delete like state in `mediaManager`, the liked-media fetches and their `Http` methods (web and mobile; `useCollectionLikes` and `setCollectionSongsLiked` too)
- [ ] Delete `/user/liked-media`, `/user/like/*` routes if unused (moved to S12: restored for clients from before the sync engine, §6.5; `/featured/liked` stays for featured queues)
- [ ] Verify: liking one song re-renders only that row (React profiler) (covered by `useLikes.test.tsx`, which counts renders of a second row; not profiled in the running app)
- [ ] Verify: two-client test and §2 budgets (likes added to `twoClients.ts`, live, offline and optimistic-versus-log; not run here, it needs PostgreSQL; budgets not measured)

### 12.7 S3 — settings

- [ ] Backend `settings` source with one row per user from the `user` table
- [ ] One mutation per setting: lang, theme, crossfade, volume, repeat mode, random queue, loudness normalization, download settings, heatmap visibility
- [ ] Handler test per mutation
- [ ] Profile fields (name, avatar) in the row; avatar and password stay REST
- [ ] Domain table, mutations, selectors and commands
- [ ] `baseUserManager`, web `userManager` and mobile `userManager` read selectors and stop mirroring atoms
- [ ] Web settings screen uses commands
- [ ] Mobile settings sections (`LanguageSection`, `ThemeSection`, `CrossfadeSettings`, `ProfileSection`, `AccountSection`) use commands
- [ ] Player reads volume, crossfade, repeat, random and normalization from selectors on all platforms
- [ ] Delete the `/user/*` setter routes and `Http` methods no client uses
- [ ] Verify: a setting changed on desktop applies on the phone while it plays
- [ ] Verify: two-client test and §2 budgets

### 12.8 S4 — pins and bookmarks

- [ ] Backend `pins` source and mutations pin, unpin, reorder, with tests
- [x] Backend `bookmarks` source and mutations add, update, remove, with tests: `BookmarksSyncSource` (a `UserTableSyncSource` over `core.bookmark`, schema 4) and `bookmarkMutations.py` (the client picks the id; another user's bookmark is refused; adding again or removing a missing one is accepted). `test_sync_bookmarks.py` was not run here: it needs `ROCKIT_TEST_DATABASE_URL`
- [ ] Domain tables, mutations, selectors and commands for both (bookmarks done: `bookmarksTable`, `bookmarkMutations`, `selectMediaBookmarks`, `bookmarkCommands`)
- [ ] Web navigation pins use selectors and commands
- [x] Web bookmarks use selectors and commands: one shared `BaseBookmarkManager` follows the current media's rows and writes through `bookmarkCommands`, so an edit shows at once and reaches other devices
- [x] Mobile bookmarks use selectors and commands (the same `BaseBookmarkManager`)
- [ ] Delete `navigation_pins_changed` WS message
- [ ] Delete the fetch paths in `navigationPinsManager` (both `bookmarkManager`s no longer fetch)
- [ ] Delete `/bookmark/*` and navigation pin routes no client uses
- [ ] Verify: two-client test and §2 budgets

### 12.9 S5 — local library search

- [ ] Extend `syncSearch.ts` with sorting and paging that match the current screens
- [ ] Test search over the large-library fixture within budget
- [ ] Web `useLibrarySongSearch` reads local search
- [ ] Mobile `useLibrarySongSearch` reads local search
- [ ] Delete `usePagedSearch` if no other caller uses it
- [ ] Delete `/user/library/songs/search` and its backend search path
- [ ] Update `docs/frontend/library-song-search.md`
- [ ] Verify: results on every keystroke within one frame, offline included

### 12.10 S6 — queue

**Queue generation** (done ahead of the queue table: starting a list never waits for the network)

- [x] Build queues on the device from synced rows, following the server's `Collection.queue_async`: `selectCollectionQueue` (nested lists expanded in place, repeats kept, cycles skipped, songs and videos only, bookmark sections from the `bookmarks` table, the picked media whole), `selectLikedQueue`, `selectMediaQueue` and `selectLibraryPlayback` (`queueSelectors.test.ts`)
- [x] `playCollection` builds the queue locally and plays in the same tick: the chosen item starts and leads the random order, as on the server; the queue reaches the server and the user's other devices through the existing `current_queue` message, so the playback protocol is unchanged (`localQueue.test.ts` fails on any request)
- [x] Adding a list to the queue (top, random, end) reads the list from the device
- [x] "Play library" reads the library from the device (`LibraryPlaybackManager`), and web's play albums and play playlists use `playCollectionsAsync`; `expandAlbumsToPlayable` and `expandPlaylistsToPlayable` are deleted
- [x] Mobile offline playback builds the queue from the device's copy, bookmark sections included, and only walks the saved download pages for a list the device does not hold
- [x] `SyncProvider` registers the account's client and remote-query cache (`activeSync.ts`), and `SyncClient.read` runs a selector once, for managers outside React
- [ ] Featured lists the server computes (recent mix, most listened, last month, year recap, latest downloads) start locally only when their song ids are cached (`featuredSongIdsQuery`) and their rows are on the device; otherwise they still ask the server once. S10 moves them onto `RemoteQuery` with their rows
- [ ] Measure the §2 budgets for starting a list on the phones (desktop-class Chromium: 10 ms for a 5,000-entry playlist, 66 ms for "play library" at fixture size)
- [x] One queue generation for every frontend: `BaseQueueManager.startQueue(request)` with `QueueRequest` sources list, lists, library and media, resolved by `queueGeneration.ts`; mobile's `QueueManager` adds nothing, web only waits for its init, and platforms give offline state through `queuePlatform`. The backend queue routes stay until S12
- [ ] Verify in the running apps (web, PWA, APK) that a synced list starts instantly, with bookmark sections, online and offline

**Queue contents**

- [ ] Decide rows vs one document for the queue (open decision 1), and record it here
- [ ] Backend `queue` source watching `user_queue`
- [ ] Mutations set, insert, move, remove, setType, with tests
- [ ] Measure change-log growth under heavy queue editing; coalesce if needed
- [ ] Domain table, mutations, selectors and commands
- [ ] `baseQueueManager` reads the queue from selectors and writes through commands
- [ ] Web queue panel uses selectors and commands
- [ ] Mobile queue uses selectors and commands
- [ ] Native player and Bluetooth autoplay read the queue from selectors
- [ ] Confirm the playback protocol (`docs/backend/playback-synchronization.md`) still validates queue items
- [ ] Delete `current_queue` and `queue_type` WS messages
- [ ] Verify: queue edits on one device appear on the other; playback ownership unchanged
- [ ] Verify: Bluetooth autoplay works offline on the APK

### 12.11 S7 — downloads

- [ ] Backend `downloads` source watching `download`, `download_group`
- [ ] Mutations start, retry, cancel, delete, markSeen, with tests
- [ ] Keep progress percentage on `/ws`; stop writing per-percent updates to watched tables
- [ ] Domain tables, mutations, selectors and commands
- [ ] Live progress atom merged with rows in a selector
- [ ] Web downloader page and `downloaderManager` use selectors and commands
- [ ] Mobile downloader screen uses selectors and commands (replaces `useDownloads`)
- [ ] Delete `/downloader/downloads` polling and download action routes no client uses
- [ ] Verify: a download started on desktop shows progress on the phone
- [ ] Verify: two-client test and §2 budgets

### 12.12 S8 — notifications

- [ ] Backend `notifications` source watching `notification`
- [ ] Mutations markRead and markAllRead, with tests
- [ ] Domain table, mutations, selectors (unread count, inbox) and commands
- [ ] `notificationInbox` and web `notificationManager` read selectors
- [ ] Mobile notification button and inbox read selectors
- [ ] Delete `notifications_changed` and `notification_state` WS messages
- [ ] Delete notification list and read routes no client uses
- [ ] Verify: reading on one device clears the badge on the other

### 12.13 S9 — social

- [ ] Design cross-user change resolution for friends, requests and shares; test it
- [ ] Backend `friends`, `friend_requests`, `shares` sources
- [ ] Mutations request, accept, reject, remove, block, unblock, share, markShareSeen, deleteShare, with tests
- [ ] Domain tables, mutations, selectors and commands
- [ ] `friendManager` and `sharingManager` read selectors and write commands
- [ ] Web friends page uses selectors
- [ ] Mobile friends screen and `ShareMediaComposer` use selectors and commands
- [ ] Friend search becomes a `RemoteQuery`
- [ ] Presence and online users stay on `/ws`
- [ ] `friend_activity` becomes a `RemoteQuery` invalidation signal
- [ ] Delete `social_changed` WS message and friend routes no client uses
- [ ] Verify: a request sent from user A appears for user B instantly; accepting updates both

### 12.14 S10 — listens and derived views

- [ ] `listen.record` batch endpoint (outbox flush) with idempotency test
- [ ] Decide how `recent` is written (open decision 2), and record it here
- [ ] Backend `recent` source (last N items)
- [ ] Client outbox records listens, intervals, skips, seeks and clicks
- [ ] Remove the direct listen writes from the players on all platforms
- [ ] Home screen data as `RemoteQuery` (web and mobile `useHomeData`, `ForYouRow`)
- [ ] Stats as `RemoteQuery` (web stats pages, mobile `StatsClient`, `InsightsPanel`)
- [ ] Featured mixes as `RemoteQuery` (liked, most listened, recent mix, last month, year recap, latest downloads)
- [ ] Recommendations as `RemoteQuery` (`RecommendationsList`)
- [ ] Heatmap, streak, levels as `RemoteQuery` (`listeningHeatmapManager`)
- [ ] Invalidate those queries when the outbox flushes
- [ ] Delete `media_listened` WS message as a data carrier
- [ ] Delete the direct fetches these replace
- [ ] Verify: listens recorded offline reach the server on reconnect, exactly once

### 12.15 S11 — catalog and search

- [ ] Backend `artists` table on the media source
- [ ] Move audio bounds and loudness into the `media` row
- [ ] Artist page as `RemoteQuery` plus subscribed catalog rows (web and `ArtistScreen`)
- [ ] Lyrics as `RemoteQuery` (`PlayerLyrics`)
- [ ] Related songs as `RemoteQuery` (`PlayerRelated`)
- [ ] Lyrics correction and metadata edits as mutations on catalog rows (`EditMetadataModal`, `LyricsCorrectionPanel`)
- [ ] Provider search as `RemoteQuery` with local results first (`searchManager`, mobile `useSearch`)
- [ ] URL match as `RemoteQuery`; `url.add` stays REST
- [ ] Radio browsing as `RemoteQuery` (`stationManager`, `RadioScreen`)
- [ ] Vocabulary as a versioned bundle cached per language (`vocabularyManager` on both apps)
- [ ] Prefetch on hover on desktop
- [ ] Prefetch when a row becomes visible on mobile
- [ ] Prefetch the next queue item's audio
- [ ] Verify: opening an artist or album seen before is instant offline

### 12.16 S12 — cleanup

- [ ] Enforce the `Http` lint rule in every UI folder
- [ ] Remove every durable-state message from `/ws`; only playback, presence, progress and listen together remain (with `core/framework/sync/legacyMessages.py`, once no supported client from before the sync engine is left)
- [ ] Delete `useFetch` in web and mobile
- [ ] Delete manager code left only mirroring server state
- [ ] Delete `Http` methods with no caller
- [ ] Delete REST routes with no caller (including `POST /media/collection/{id}/queue`, `POST /featured/{id}/queue` and `GET /media/collection/{id}/playable` once no client falls back to them)
- [ ] Delete unused generated DTOs and their backend response models
- [ ] Remove `eventManager` events with no listener
- [ ] Confirm no `page.tsx` fetches user data on the server
- [ ] Decide whether the playback socket moves onto `/sync/v1` (open decision 3), and record it here
- [ ] Update `docs/frontend/architecture.md` with the final data flow
- [ ] Move this plan to `docs/archive/` with its completion date
