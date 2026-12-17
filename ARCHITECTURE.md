# Architecture

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router |
| Server state | TanStack Query |
| Local UI state | Zustand |
| Drag and drop (board) | dnd-kit (touch sensors) |
| Backend | Cloudflare Worker (Hono-style router or plain fetch handler) |
| Source of truth | Cloudflare D1 |
| Realtime | Durable Object per space, WebSocket hibernation API |
| Auth | Existing `auth.imantas.de` via `@desrius/auth-client` and `@desrius/auth-server` |
| Shell and tokens | `@desrius/app-shell`, `@desrius/design-tokens` |
| Package manager | pnpm |
| Tests | Vitest (unit, Worker), Playwright (e2e, mobile viewport) |

Not used in the MVP: tldraw, Yjs/CRDT, WASM, R2.

## Why D1 plus Durable Objects

- D1 holds durable, queryable data (search, "My tasks", notifications across spaces).
- A Durable Object per space coordinates live connections, presence, soft locks and broadcasts.
- Writes: client sends a mutation over WebSocket or HTTP, the DO validates, writes to D1, then broadcasts. D1 remains authoritative; the DO keeps only ephemeral state (presence, locks, cursors).
- DO eviction loses nothing important; clients resync from D1 on reconnect.

## Platform integration

Follow the existing apps (`news`, `contract-manager`, `vacation-planner`):
- Wrap the UI in `AppShell` with `appId="together"`.
- Verify the platform JWT on every request in the Worker with `@desrius/auth-server`.
- Register the app in the platform app catalog (see `../app-integration-example.md`).
- No own login, no own user table beyond a lightweight profile mirror keyed by platform user id.

## Repository layout (single repo, own Cloudflare project)

```text
together/
├── apps/
│   ├── web/              React PWA
│   └── api/              Worker: HTTP API, auth check, SpaceRoom Durable Object
├── packages/
│   ├── core/             shared types, zod schemas, limits, protocol definitions
│   └── database/         migrations and query helpers
├── pnpm-workspace.yaml
└── wrangler.toml
```

`packages/core` is imported by both web and api, so the protocol is typed end to end.

## Request flow

```text
Browser (PWA)
  ├─ HTTPS ─► Worker ─ verify JWT ─► D1 (queries, mutations)
  └─ WSS ──► Worker ─ verify JWT + membership ─► SpaceRoom DO (per space)
                                                   ├─ presence, locks (memory)
                                                   └─ broadcast after D1 write
```

## Free-tier guardrails

- Never persist presence or cursor positions.
- Batch and debounce note autosave (800ms) and board moves (send on drop).
- Use WebSocket hibernation so idle rooms cost nothing.
- Close sockets for backgrounded tabs after a timeout; reconnect on foreground.
