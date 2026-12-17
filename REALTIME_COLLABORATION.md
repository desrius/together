# Realtime Collaboration

## Model

- One `SpaceRoom` Durable Object per space (id = space id), using the WebSocket hibernation API.
- D1 is authoritative. The DO validates, writes to D1, then broadcasts the result.
- Conflict strategy: last-write-wins per field with a `version` check, plus soft editing locks.
  No CRDT/Yjs in the MVP. Revisit only if simultaneous editing of the same note body becomes a real problem.

## Connection lifecycle

1. Client opens `wss://together.imantas.de/api/spaces/:id/ws` with the session cookie or token.
2. Worker verifies JWT and space membership, then forwards to the DO with the verified user id.
3. DO accepts the socket, tags it with user id, and sends `hello` with presence snapshot and current locks.
4. Client fetches (or already has) the space snapshot over HTTP and requests `sync` with its `lastSeenAt`.
5. On disconnect the client reconnects with exponential backoff (1s, 2s, 4s, up to 30s, with jitter), then resyncs.
6. Heartbeat: client `ping` every 25s, DO closes dead sockets.

## Messages

Envelope: `{ id, type, ts, payload }`. All schemas live in `packages/core` as zod types.

Client to server:

| Type | Payload |
|---|---|
| `note.create` | note fields |
| `note.update` | `noteId`, `baseVersion`, changed fields |
| `note.move` | `noteId`, `x`, `y`, optional `size` (sent on drop only) |
| `note.delete` / `note.archive` | `noteId` |
| `task.upsert` | task fields incl. `assigneeId`, `dueDate`, `done` |
| `task.delete` | `taskId` |
| `comment.create` | `noteId`, optional `taskId`, `body` (mentions parsed server-side) |
| `lock.acquire` / `lock.release` | `noteId` |
| `presence.update` | `activeNoteId`, optional `cursor` |
| `sync` | `since` |
| `ping` | none |

Server to clients:

| Type | Notes |
|---|---|
| `hello` | presence, locks, server time |
| `note.created`, `note.updated`, `note.moved`, `note.deleted` | include authoritative row and `version` |
| `task.upserted`, `task.deleted` | |
| `comment.created` | |
| `presence.changed` | who is online and which note they view |
| `lock.changed` | holder, `noteId`, expiry |
| `ack` / `error` | refer to client message `id`; error carries a code and, on version conflict, the current row |
| `notification.created` | sent only to the target user's sockets |
| `member.changed` | membership change or removal; removed users are disconnected |

## Soft locks

- Acquired when a user focuses a note editor; held in DO memory with a 45s TTL, refreshed by activity.
- Others see "Anna is editing" and a read-only view with "Edit anyway" after the TTL elapses.
- Locks are advisory. The version check is the safety net.

## Notifications

- Mentions and assignments are created in D1 by the server in the same transaction as the comment or task change.
- Delivery: `notification.created` over any open socket of that user (needs a lightweight per-user channel; either route via the space DO or a `UserInbox` DO, decide in phase 5 and record it).
- Offline delivery (Web Push) is phase 7 and optional.

## Offline

- Queue mutations in IndexedDB with a client-generated id; replay in order after reconnect.
- On `version_conflict`, keep the server version and show a "your change was not applied" toast with a copy option for text bodies.
