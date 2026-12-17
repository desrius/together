# API and Services

All routes live under `/api`, require a valid platform JWT, and return JSON.
Errors use `{ "error": { "code": "...", "message": "..." } }` with appropriate status codes.
Every space route first verifies membership (404 for non-members to avoid leaking existence).
Request bodies are validated with zod schemas from `packages/core`.

## Session

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | Profile (created on first call), counters (owned spaces) |

## Spaces

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/spaces` | Spaces I belong to, with unread and open task counts |
| POST | `/api/spaces` | Create (enforces owned-space limit) |
| PATCH | `/api/spaces/:id` | Rename, change `view` (owner) |
| DELETE | `/api/spaces/:id` | Delete (owner) |
| GET | `/api/spaces/:id` | Snapshot: members, notes, tasks, latest comments |
| GET | `/api/spaces/:id/ws` | WebSocket upgrade, see REALTIME_COLLABORATION.md |

## Notes, tasks, comments

HTTP equivalents exist for every WebSocket mutation so the app works for offline replay and simple clients.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/spaces/:id/notes` | Create |
| PATCH | `/api/notes/:noteId` | Update with `baseVersion` (409 on conflict, returns current row) |
| DELETE | `/api/notes/:noteId` | Delete |
| POST | `/api/notes/:noteId/tasks` | Add task |
| PATCH | `/api/tasks/:taskId` | Update text, done, assignee, due date |
| DELETE | `/api/tasks/:taskId` | Delete |
| GET | `/api/notes/:noteId/comments` | List |
| POST | `/api/notes/:noteId/comments` | Create (parses `@mentions` against members) |

## Cross-space

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/tasks?assignee=me&done=false` | My tasks |
| GET | `/api/search?q=` | FTS across accessible spaces |
| GET | `/api/notifications` | Inbox, paginated |
| POST | `/api/notifications/read` | Mark read (ids or all) |

## Members and invitations

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/spaces/:id/invitations` | Owner invites by email (limit, rate limit) |
| DELETE | `/api/invitations/:id` | Revoke |
| GET | `/api/invitations/:token` | Preview (space name, inviter), requires login |
| POST | `/api/invitations/:token/accept` | Accept (checks expiry, limit, email match optional) |
| DELETE | `/api/spaces/:id/members/:userId` | Owner removes member, or member leaves (own id) |

## Services inside the Worker

- `auth`: JWT verification, user context.
- `spaces`, `notes`, `tasks`, `comments`: D1 access and business rules, shared by HTTP handlers and the DO.
- `notifications`: creation on mention/assignment/completion.
- `invitations`: token generation (32 random bytes, only the SHA-256 hash is stored), email sending (provider decided in DECISIONS.md).
- `limits`: all limit checks in one place.
