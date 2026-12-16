# Desktop and mobile deployment

The desktop application is `apps/web` (Next.js). The mobile product is
`apps/mobile`: Expo/React Native for Android and Expo/React Native Web for the iOS
Home Screen PWA. Both use the same backend, generated DTOs, vocabulary, portable
managers, theme and universal presenters. They do not mount each other's shells.

## Build targets

- Desktop: `pnpm build:web`; existing `apps/web/Dockerfile` serves Next on port 3000.
- Mobile PWA: `EXPO_PUBLIC_BACKEND_URL=https://your-api.example pnpm --filter @app/mobile build:web`;
  `apps/mobile/dist` is a static SPA, with a generated manifest and service worker.
- Native Android: the existing checked-in Android project and preview/production
  Gradle/EAS profiles. Preserve its custom audio, Bluetooth and automotive services;
  do not regenerate with `expo prebuild --clean`.
- A TWA is not the Android application selected here. A browser-hosted Android PWA
  can use the same web output, with browser capabilities rather than native ones.

`apps/mobile/Dockerfile.pwa` builds only static mobile assets into an unprivileged
Nginx image listening on 8080. `compose.mobile.yaml` is an explicit opt-in overlay;
its `mobile-pwa` profile does not change the existing backend or desktop services.
Set `EXPO_PUBLIC_BACKEND_URL` at build time and terminate HTTPS at the existing
reverse proxy. No production hostname, DNS or proxy configuration is changed by
this PR. For a local export preview, use `pnpm --filter @app/mobile preview:web`.

The public backend URL is embedded in each frontend bundle. A different backend
requires a rebuild. The mobile host needs SPA fallback for extensionless routes,
404 for missing build assets, immutable caching for hashed Expo assets, and
revalidation for HTML, manifest and service worker. The supplied Nginx configuration
implements this behavior. It never proxies API requests or caches signed media URLs.

## Origin and authentication rollout

Use a separate mobile origin when activating this target. Add that exact HTTPS
origin to the backend's existing CORS allowlist, with credentials, and verify its
existing WEB cookie-domain policy covers the mobile browser. The PWA logs in as
WEB, uses HttpOnly cookies, and never reads the MOBILE session token. Android logs
in as MOBILE and keeps the token in SecureStore. Do not introduce a JS-readable
browser token or broaden cookies/CORS to arbitrary origins.

An installed PWA's origin, service worker, IndexedDB and Cache Storage do not move
when a new subdomain appears. Existing installations must keep their original
origin until rollout is accepted, or users must install/sign in at the new origin.
Downloaded files cannot be copied silently between origins. Test rollout on a
separate origin first; do not switch existing production routing based on this PR
alone. A reverse-proxy document redirect may be enabled after acceptance; do not
redirect media/API requests or append session credentials to redirect URLs.

The desktop source no longer mounts the old mobile navigation/player. Coordinate
activation of the mobile host and entry link/routing with the desktop deployment,
so phone users are not left with a desktop layout at their previous entry URL.
Rollback consists of retaining the previous frontend image/origin; backend and S3
objects require no migration or rollback.

## Offline and platform limits

The mobile PWA caches its public shell in Cache Storage and audio/optional artwork
in the shared IndexedDB offline store. Private response metadata is namespaced by
account, bounded and validated against generated schemas when replayed. Network
failure can use cached data; HTTP authentication/server failures remain failures.
The service worker never caches API responses, ranged streams or cross-origin media.
Shell updates wait for the normal service-worker lifecycle; an update does not
force a reload during playback.

Browser persistence/quota APIs are best effort. There is no guaranteed seven-day
file-retention promise, and a PWA does not acquire native iOS storage/background
privileges. Android uses native files and native media/audio integrations. The new
native metadata namespace requires an online session once to seed trusted cached
responses; existing downloaded audio/video files are preserved.

Before changing the production origin, validate an installed iPhone PWA and an
installed Android APK: login/logout, offline restart, storage pressure, queue
progression, screen lock, interruption/resume and system media controls. WebKit
browser automation and native component tests supplement these device checks;
they do not replace them. Review the migration progress document and CI artifacts
for the evidence actually available at each revision.

## Sync engine releases

Every client keeps a local copy of the user's data and talks to the backend over
the `/sync/v1` WebSocket. Two version numbers guard that connection. They change
for different reasons and cost different amounts.

### Deploy order

Deploy in this order whenever a release changes the sync protocol or a row shape:

1. **Backend.** It speaks the new protocol and still accepts the previous one.
2. **Desktop web and the mobile PWA.** Browsers load the new bundle on their next
   visit, so they move to the new protocol within minutes.
3. **Android APK.** Users install it when they choose, so it is the last client to
   move. The backend keeps serving it on the previous protocol meanwhile.

The backend accepts the current and the previous protocol version, and nothing
older. Ship one release with the new protocol before removing the code paths of
the old one, so an APK one release behind keeps syncing. An APK two protocol
versions behind is refused with close code `4400` and reason
`SYNC_PROTOCOL_UNSUPPORTED`. Its sync status becomes `unsupported` and it stops
reconnecting until it is updated, so it does not retry in a loop.

Rolling back the backend across a protocol bump breaks clients that already
updated. Roll back the web and PWA bundles with it, or ship the fix forward.

### Protocol version

`PROTOCOL_VERSION` in `apps/backend/core/framework/sync/syncConnection.py` and
`SYNC_PROTOCOL_VERSION` in `packages/shared/src/lib/sync/engine/syncClient.ts` describe the
message format: message types, their fields, and the meaning of close codes.
Increase both by one, in the same pull request, when a message changes in a way an
older peer cannot read. Fields that an older peer can ignore do not need a bump.

The server answers `welcome` with the client's own version and records it as
`SyncConnection.protocol`. Where a message differs between the two supported
versions, branch on that value. Delete those branches in the release after next.

### Schema version

`SCHEMA_VERSION` in `apps/backend/core/framework/sync/syncRegistry.py` and
`ROCKIT_SYNC_SCHEMA_VERSION` in `packages/shared/src/lib/sync/domain/rockitSyncSchema.ts`
describe the shape of the synced rows. Bump both together, in the same pull
request, when a row a client stores changes shape: a field is added, removed,
renamed or changes type, or a table is added or removed.

1. Change the backend row model and regenerate the DTOs from the repository root:
   `uv run --project apps/backend python -m apps.backend models`.
2. Update the client table definitions in `packages/shared/src/lib/sync/domain/tables/`.
3. Increase `SCHEMA_VERSION` and `ROCKIT_SYNC_SCHEMA_VERSION` to the same new value.

A client whose stored schema differs from the server's discards its copy and
downloads everything again, showing the bootstrap progress bar. This is always
correct but costs every user a full download, so collect row-shape changes into
one release instead of bumping once per change.

A schema bump follows the same deploy order. An older client keeps working: it
receives one bootstrap in the new shape and validates it with the schemas it was
built with, so a change those schemas cannot read also needs a protocol bump. The
client stores the server schema its rows arrived in and sends that version in
`hello`, so after this one bootstrap it catches up normally. Once the user
updates the app, its own schema changes, so it discards the stored copy and
downloads everything once more.
