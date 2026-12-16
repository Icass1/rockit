# Rockit — repository guidance

Rockit is a self-hosted music player with a Next.js web app, an Expo React Native
mobile app, and an async FastAPI backend backed by PostgreSQL and S3-compatible
object storage. This is a pnpm/Turborepo workspace; Python dependencies use uv.

## Application instructions

Read the applicable application guide before changing its code. For changes across
applications, read each affected guide:

- [Web application](apps/web/AGENTS.md): Next.js, React, styling, browser playback,
  hydration, and web checks.
- [Backend application](apps/backend/AGENTS.md): API layers, database access,
  providers, error handling, Python conventions, and backend checks.
- [Mobile application](apps/mobile/AGENTS.md): Expo routing, native components,
  playback, platform behavior, and mobile checks.

Application instructions supplement this file within their application directory.

## Workspace layout

- `apps/web/`: Next.js 16, React 19, TypeScript, Tailwind CSS v4.
- `apps/mobile/`: Expo, React Native, TypeScript.
- `apps/backend/`: FastAPI, Pydantic, async SQLAlchemy, asyncpg, providers, CLI,
  and Python tests.
- `packages/shared/`: shared HTTP client, generated DTOs, models, managers, audio,
  authentication, and utilities.
- `packages/config/`: shared frontend configuration.
- `scripts/`: workspace checks, builds, and release tooling.

## Shared rules

- Write code, comments, and identifiers in English.
- Follow existing patterns and keep changes focused on the requested behavior.
- Use configured absolute imports. Do not add production `console.log` or
  `console.warn` statements.
- Keep business logic in domain services, playback managers, or backend framework
  classes, outside UI components. Web rendering and state follow its application guide.
- Keep credentials out of source control and logs. Use environment configuration.
- Use public UUID identifiers in client APIs; database integer IDs stay internal.
- Validate API responses with the generated Zod schemas and use the existing HTTP
  client. Preserve authentication and session handling on every request.
- Never edit `packages/shared/src/dto/` by hand. Change backend models and regenerate
  from the repository root:

    ```sh
    uv run --project apps/backend python -m apps.backend models
    ```

- Place shared TypeScript types, interfaces, and enums in
  `packages/shared/src/models/`; application-specific ones belong in
  `apps/web/models/` or `apps/mobile/models/`. Component prop types may stay with
  the component. Use the aliases configured in each application's `tsconfig.json`.
- Shared code must remain compatible with web and native runtimes. Keep browser
  APIs and native integrations in their application adapters.
- Source user-facing text from the backend vocabulary. Web uses its server resolver
  and vocabulary Context; mobile uses its vocabulary manager/provider. Add
  feature-prefixed keys to the backend vocabulary and update all relevant languages.

## Sync engine data flow

User data is moving, one feature at a time, from REST fetches and WebSocket
messages onto the local-first sync engine (`/sync/v1`). In features that have
moved, and in all new code for them:

1. UI never calls the network. Components and screen hooks read synced rows
   through domain selectors, remote-only data through `RemoteQuery`, and live
   state (playback, presence, download progress) through atoms fed by `/ws`.
   The HTTP client is imported only by the sync engine, domain commands and
   platform adapters.
2. Every write to user-owned state is a named mutation defined once in
   `packages/shared/src/lib/sync/domain/`: an optimistic `apply` on the client
   and a `@sync_mutation` handler on the server sharing the generated args DTO.
   UI calls the domain command, never `client.mutate` with a literal name.
3. Server mutation handlers only write `core` tables; the change log delivers
   the resulting rows. A non-OK result rejects the mutation, which the client
   drops and reports.
4. Synced rows have one owner, the client's `SyncStore`. Managers do not mirror
   them into atoms; a manager that only mirrored server state is deleted.
5. Ephemeral state never enters the change log; it travels on `/ws`.
6. Binary and credential operations stay on REST (audio, images, uploads, zip
   export, password, login). Rows they create reach clients through the log.
7. Every row and message is validated with the generated Zod schemas.

The engine lives in `packages/shared/src/lib/sync/engine/`, the Rockit tables,
mutations, selectors and commands in `packages/shared/src/lib/sync/domain/`,
the engine types in `packages/shared/src/models/{interfaces,types}/syncEngine.ts`
and the React bindings in `packages/ui/src/headless/sync/`.

## Development and verification

Use Python 3.12 and the pnpm version pinned in `package.json`. From the root:

```sh
uv sync --project apps/backend --locked --dev
pnpm install --frozen-lockfile
pnpm dev:backend
pnpm dev:web
pnpm dev:mobile
```

Run the checks in each affected application guide. For shared client changes, check
both web and mobile; `pnpm typecheck` checks the frontend workspace. For API changes,
regenerate DTOs and check the backend plus affected clients.

The full workspace gate is `pnpm check`, or run `pnpm check:backend` and
`pnpm check:frontend` separately. These scripts install dependencies; the backend
script regenerates DTOs, and the frontend script formats source files. Review their
resulting diffs before finishing. Report what was checked and any checks that could
not run.

## Instruction maintenance

Keep general rules here and application-specific workflows in the three application
`AGENTS.md` files. Keep these guides self-contained: do not link to or require
reading supplementary documentation. Preserve technical reference material separately
from the agent instruction hierarchy.
