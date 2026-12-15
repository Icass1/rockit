# Sync engine platform migration plan

This plan moves every Rockit client — the Next desktop app, the Expo mobile app
as an iOS Home Screen PWA (React Native Web) and as the Android APK — onto the
local-first sync engine proven in `apps/sync-lab`. It covers the backend, the
shared packages and both applications.

The goal is that daily use never waits for the network. A progress bar on the
first login is the only acceptable wait.

## 1. Decision: new data layer, existing apps, one slice at a time

We do not rewrite the applications and we do not patch the current data flow.
We build the new data layer completely, then move the existing applications
onto it one feature ("slice") at a time. Each slice deletes the old path for that
feature in the same pull request.

| Option | Why not |
| --- | --- |
| Rewrite the apps from the sync-lab | The sync-lab is about 1,000 lines of UI. The apps are about 460 (web) and 260 (mobile) source files, plus `packages/ui`, `packages/theme` and `packages/platform-browser`. Most of their value is platform work that took many iterations to get right: iOS PWA playback and safe areas, Android Bluetooth autoplay, Media Session, crossfade, loudness normalization, offline media, PiP. A rewrite would rebuild all of that while `develop` keeps shipping features it would also have to copy. |
| Refactor the current managers in place | The current flow is the problem. Web managers own atoms that are refreshed by about 154 `Http` calls, 21 WebSocket message types and `eventManager` listeners. Mobile skips managers and fetches inside about 40 hooks and components. Patching this leaves two sources of truth side by side. |

The approach is safe because of how the engine is built: Postgres triggers write
every change to watched `core` tables into the change log. A feature that still
writes through REST therefore still updates every synced client. Migrated and
not-yet-migrated features never disagree about the data, so there is never a
period with two truths.

## 2. What "instant" means

These budgets are the acceptance criteria for every slice. They are measured on
a mid-range Android phone (APK), an iPhone PWA and desktop Chrome, using the
large-library fixture (§6.2).

| Interaction | Budget |
| --- | --- |
| Navigate to any screen whose data is synced | Content in the first frame after navigation; no skeleton, no spinner |
| Any user mutation (rename, like, add to playlist, reorder, settings) | Visible in the same frame as the input |
| Same mutation on the user's other connected devices | Under 500 ms on a normal connection |
| Cold start with local data | Last-known data on screen within 300 ms of the JS bundle running |
| Offline | Every synced screen works; mutations queue and replay on reconnect |
| Remote-only data (provider search, recommendations, stats) | Cached result first, refreshed in the background; a first-ever request may wait on the network, and this is the only exception |

The network is still involved in three places, and the plan does not hide that:
provider search, the first time a catalog item outside the user's data is opened,
and the start of audio that is neither downloaded nor prefetched. Each has a
mitigation (§4.4, §8 S11), but none can be guaranteed instant.

## 3. Where the engine is today

On `feature/sync-engine`:

**Backend** (`apps/backend/core/framework/sync`, about 2,500 lines)

- `SyncSource` plug-in interface: a snapshot (batched bootstrap with totals for
  the progress bar), `changes_async` (turns change-log rows into row operations
  for one user) and `rows_for_ids_async` (fetch and subscribe).
- `register_sync_source` and `@sync_mutation` registry. Features register
  themselves, so the engine knows nothing about media.
- One source so far, `MediaSyncSource`, with client tables `library`,
  `collections` and `media`, plus the playlist mutations create, rename, add
  media and remove media.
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
        Domain["sync/domain: tables · mutations · selectors · commands"]
        Engine["sync/engine: SyncClient · SyncStore · RemoteQuery · Outbox"]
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

| Class | Storage | Read path | Write path | Examples |
| --- | --- | --- | --- | --- |
| Synced user state | `SyncStore`, persisted | Selectors, synchronous | Optimistic mutation | Library, playlists, likes, settings, pins, bookmarks, queue contents, downloads, notifications, friends |
| Cached catalog | `SyncStore`, kept while referenced | Selectors after `subscribe` | Server only (or a metadata mutation) | Songs, albums, artists, videos, stations reached from user data or opened on demand |
| Live | In-memory atoms | `/ws` message → atom | `/ws` message | Playback ownership and position, presence, download percentage, listen together |
| Remote query | `RemoteQuery` cache, persisted per account | Cached value, then refreshed in the background | None (read only) | Provider search, recommendations, stats, featured mixes, artist pages, lyrics, radio browsing |
| Write-only events | Outbox, persisted | — | Batched outbox flush | Listens, listen intervals, skips, seeks, clicks |

### 4.3 Package layout

```
packages/shared/src/sync/
├── engine/              # SyncClient, SyncStore, RemoteQuery, Outbox, protocol (moved from lib/sync)
├── domain/
│   ├── tables/          # one file per client table: schema + references + indexes
│   ├── mutations/       # one file per feature: optimistic apply for each mutation
│   ├── selectors/       # pure reads over SyncStore: getPlaylist, getLibraryItems, …
│   └── commands/        # the API UI calls: playlists.rename(id, name) → client.mutate(...)
└── index.ts
packages/ui/src/headless/sync/   # SyncProvider, useSyncQuery, useRemoteQuery, feature hooks
packages/platform-browser/src/sync/  # IndexedDB storage, browser socket and lifecycle adapters
apps/mobile/platform/sync.native.ts  # SQLite storage, AppState resume, network adapter
```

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

| Domain | Class | Client table(s) / primitive | Mutations / operations | Replaces |
| --- | --- | --- | --- | --- |
| Library | Synced | `library` (exists) | `library.add`, `library.remove` | `library_media_added/removed` WS, `libraryManager`, mobile `useLibraryData` |
| Playlists | Synced | `collections`, `media` (exist) | create, rename, delete, addMedia, removeMedia, reorder, setDisabled, addContributor, removeContributor, setImage (image uploaded via REST, then the mutation points to it) | `playlist_created/renamed/deleted`, `media_added/removed_to_playlist` WS, `playlistManager`, `albumManager` |
| Albums, songs, artists, videos | Cached catalog | `collections`, `media`, new `artists` | — | `/media/album`, `/media/song`, `/media/{id}` fetches in managers and mobile `useMedia` |
| Liked media | Synced | `likes` | `like.add`, `like.remove` | `/user/liked-media`, `/user/like/*`, `mediaManager` like state |
| User settings | Synced | `settings` (one row) | lang, theme, crossfade, volume, repeat mode, random queue, loudness normalization, download settings, heatmap visibility | `/user/*` setters, `userManager` / `baseUserManager` mirrored atoms |
| Profile, password, avatar | REST | `settings` / `profile` row reflects the result | — | Kept; mobile and web read the profile from sync |
| Navigation pins | Synced | `pins` | pin, unpin, reorder | `navigation_pins_changed` WS, `navigationPinsManager` fetches |
| Bookmarks | Synced | `bookmarks` | add, update, remove | `/bookmark/*`, both `bookmarkManager` fetch paths |
| Library song search | Local | selector over `library` + `collections` + `media` | — | `/user/library/songs/search`, `usePagedSearch` for the library |
| Queue contents | Synced | `queue` (items + queue type) | set, insert, move, remove, setType | `current_queue`, `queue_type` WS; queue loading in `baseQueueManager` |
| Playback | Live | `/ws` (protocol in `docs/backend/playback-synchronization.md`, unchanged) | — | Nothing; the playback socket keeps its ownership model |
| Downloads | Synced + live | `downloads`, `download_groups` + `/ws` progress | start, retry, cancel, delete, markSeen | `/downloader/downloads` polling, mobile `useDownloads`, `downloaderManager` list state |
| Notifications | Synced | `notifications` | markRead, markAllRead | `notifications_changed`, `notification_state` WS, inbox fetches |
| Friends, requests, blocks, shares | Synced | `friends`, `friend_requests`, `shares` | request, accept, reject, remove, block, unblock, share, markShareSeen, deleteShare | `social_changed` WS, `friendManager` / `sharingManager` fetches |
| Presence, online users | Live | `/ws` | — | Kept |
| Friend activity, stats, levels, leaderboard, vibe | Remote query | `RemoteQuery` | — | `friend_activity` WS becomes an invalidation signal |
| Listen together | Live | `/ws` | invite/join/leave stay REST commands | Kept |
| Listening events | Write-only | Outbox → `listen.record` batch | — | `media_listened` WS as a data carrier; listen POSTs |
| Recently played | Synced | `recent` (last N items) | Written by the server from listens | Home "recently played" fetch |
| Home, stats, featured mixes, year recap, heatmap, streak, recommendations | Remote query | `RemoteQuery`, invalidated by the outbox | — | `/stats/*`, `/featured/*`, `/recommendation/*` fetches in pages, managers and mobile hooks |
| Artist page, related songs, lyrics, audio bounds | Remote query (bounds move into the `media` row) | `RemoteQuery` | Lyrics correction and metadata edits as mutations on catalog rows | Direct fetches in `ArtistScreen`, `PlayerLyrics`, `PlayerRelated` |
| Provider search, URL match, radio browsing | Remote query | `RemoteQuery` | `url.add` stays REST (it starts server work) | `searchManager` fetches, mobile `useSearch` |
| Vocabulary | Static | Versioned bundle cached per language | — | Fetch-on-start in `vocabularyManager` |
| Auth, admin, builds, version, uploads, zip export, images, audio | REST | — | — | Out of scope; unchanged |

## 6. Phase 1 — finish the engine

Nothing in the apps changes in this phase. Every item is proven in the sync-lab
and covered by tests before Phase 3 starts.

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

### 6.3 Shared React bindings

- Move `SyncProvider`, `useSyncQuery` (rebuilt on `useSyncExternalStore`) and
  `useViewer` into `packages/ui/src/headless/sync`, so Next, React Native Web and
  React Native share one implementation.
- Selectors return structurally shared results, so an unchanged row keeps its
  identity and memoized rows do not re-render.

### 6.4 Account lifecycle

- One storage namespace per user public id.
- Sign-out stops the client, wipes that namespace and clears `RemoteQuery` and
  the outbox.
- A 4001 close from the server signs the user out on every platform.
- Account switching starts a new client; nothing from the previous account is
  ever shown.

### 6.5 Protocol and schema evolution

- Keep `SCHEMA_VERSION` global. A mismatch re-bootstraps, which is correct but
  costs a progress bar, so changes to row shapes are batched into releases.
- The server accepts the previous protocol version for one release, so the APK
  (which updates later than the web) keeps working during a deploy.
- Document the deploy order: backend, then web and PWA, then the APK.

### 6.6 New primitives

- **`RemoteQuery`** as described in §4.4.
- **Outbox**: persisted, batched, idempotent by event id, flushed on connect, at
  an interval and on going to the background. It reuses the pending-mutation
  path with an `apply` that only updates local derived rows (for example
  `recent`).
- **Rejections**: the `rejections` atom drives one shared toast per platform
  with vocabulary keys (`SYNC_REJECTED_*`).
- **Bootstrap screen**: one shared presenter in `packages/ui` that shows the
  `status.progress` of the first login.

### 6.7 Diagnostics

- A development panel (built from the sync-lab `StatusBar`): phase, cursor,
  pending mutations, last round-trip time, rows per table.
- Backend logs and counters: bootstrap duration, catch-up size, mutation
  latency, rejections by name, log length.

### 6.8 Tests that gate Phase 3

- Rebase convergence property test: random interleavings of local mutations,
  server changes, rejections and reconnects always end equal to server state.
- Two-browser Playwright test in the sync-lab: a mutation on one context appears
  on the other, including while one is offline and reconnects.
- Storage adapter contract tests run against memory, IndexedDB (fake-indexeddb)
  and SQLite.

## 7. Phase 2 — domain layer

- Move `rockitSync.ts` into `sync/domain`, one file per table and per feature.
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
`feature/sync-engine`. It is done when:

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

| Slice | Contents | Why here |
| --- | --- | --- |
| **S0 Shell** | `SyncProvider` in both apps, storage adapters, account lifecycle, bootstrap screen, diagnostics panel, lint rule (enforced in migrated folders) | Everything else plugs into it; no feature changes yet |
| **S1 Library and playlists** | Library page, sidebar playlists, playlist page, album page, add to playlist, drag and drop, the remaining playlist mutations | Already proven in the lab; the largest share of daily use |
| **S2 Likes** | Like buttons everywhere, the liked playlist | Small; touches many screens, which tests row-level rendering |
| **S3 Settings** | Settings screen, player preferences | Removes the mirrored atoms in `userManager` |
| **S4 Pins and bookmarks** | Navigation pins, bookmarks | Small, self-contained |
| **S5 Local library search** | Library search screens | Deletes a REST route and the server-side search path |
| **S6 Queue** | Queue contents and type through sync; playback stays on `/ws` | Needs S1; must be coordinated with the playback protocol |
| **S7 Downloads** | Download list, actions, live progress | First slice combining synced rows and live state |
| **S8 Notifications** | Inbox, read state | Small |
| **S9 Social** | Friends, requests, blocks, shares, presence | First cross-user source |
| **S10 Listens and derived views** | Outbox, `recent`, home, stats, featured mixes, recap, heatmap, streak, recommendations | Introduces `RemoteQuery` invalidation |
| **S11 Catalog and search** | Artist page, lyrics, related songs, provider search, radio; prefetch on hover (desktop) and when a row is visible (mobile) | Remote-only data, made to feel instant |
| **S12 Cleanup** | Lint rule everywhere; durable messages removed from `/ws`; unused REST routes removed; Next `(app)/page.tsx` server fetch removed; old `useFetch` hooks deleted | Ends the migration |

The `apps/sync-lab` stays as the engine's test harness: the large-library
fixture, the two-client test and protocol experiments live there.

## 9. Platform notes

**Next desktop.** Pages render the app shell on the server and never fetch user
data. To keep hydration consistent, the server renders the same empty frame the
client shows while storage loads (one IndexedDB read, measured in Phase 1). The
storage read starts before React hydrates, so the frame is replaced before most
users can see it.

**iOS PWA (React Native Web).** IndexedDB can be evicted by iOS. Request
persistent storage, detect eviction and re-bootstrap. The service worker keeps
caching only the public shell. Sync data lives in IndexedDB and is never cached
through the service worker.

**Android APK.** SQLite storage. `subscribeToResume` calls `reconnectNow()` and
flushes the outbox. The network adapter pauses reconnect attempts while offline.
Bluetooth autoplay and the native player read the queue from selectors, so they
work without a connection.

## 10. Branches and releases

- Every slice branches from `feature/sync-engine` and opens a pull request into
  it. Nothing is committed to `feature/sync-engine` directly.
- Merge `develop` into `feature/sync-engine` every week, so the apps underneath
  do not drift.
- Land `feature/sync-engine` into `develop` after S1, then after each slice.
  Each slice is complete and leaves no old path behind, so no feature flags are
  needed.

## 11. Risks and open decisions

| Risk | Mitigation |
| --- | --- |
| Memory and bootstrap time for large libraries | Measured in §6.2 before any app work; paging is the fallback |
| iOS evicts IndexedDB | Persistent storage request; eviction detection; re-bootstrap |
| Queue edits are frequent and bloat the change log | Measure log growth in S6; coalesce queue edits into one row per queue if needed |
| A catalog change (an album rename) fans out to many users | `changes_async` resolves affected users with one indexed query; measure in S1 |
| The APK lags behind backend deploys | One release of protocol backward compatibility (§6.5) |
| Optimistic apply differs from the server handler | Integration tests compare the client's optimistic rows with the rows the log delivers, for every mutation |

Open decisions, to settle in the slice where they come up:

1. Whether the queue syncs as rows or as one document (S6).
2. Whether `recent` is written by triggers or by the outbox handler (S10).
3. Whether the playback socket eventually moves onto `/sync/v1` as a live lane.
   It stays separate for now, as approved.
