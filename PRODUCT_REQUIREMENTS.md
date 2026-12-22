# Product Requirements (MVP)

## Limits

| Resource | Limit |
|---|---|
| Spaces owned per user | 5 (configurable constant; the private "My notes" space does not count) |
| Members per shared space | 4 including owner (invite up to 3) |
| Note text | 20,000 characters |
| Labels per note | 8 (24 characters each) |
| Checklist items per note | 200 |
| Comment | 2,000 characters |
| Attachments | none |

Limits live in one shared constants module and are enforced on the server.

## Functional requirements

### Spaces
- Every user gets a private default space on first login.
- Create, rename, delete (owner only) shared spaces.
- Per-space view setting: `list` or `board`.
- Space switcher on mobile via bottom navigation.

### Notes
- Create (quick-add), edit title and body, delete, pin, archive.
- Colour from a fixed pastel palette (yellow, pink, blue, green, purple, white).
- Add up to 8 labels per note and filter notes by label.
- Embedded checklist items (`- [ ]` lines render as checkboxes).
- Full-text search across spaces the user can access.
- Autosave with debounce; shows last editor and time.

### Tasks
- Any checklist item or note can be turned into a task: assignee, due date, status (`open`, `done`).
- "My tasks" view: everything assigned to me across spaces, grouped by due date.

### Comments and mentions
- Comments on notes and tasks.
- `@name` mention picker limited to space members.
- A mention or assignment creates an in-app notification (badge and inbox). Push notifications are phase 7.

### Board view
- Notes shown as cards with x, y, width tier (small/medium/large) and colour.
- Touch drag, pinch/two-finger pan on a bounded, scrollable surface (not infinite).
- Same underlying items as list view.

### Collaboration
- Live updates for all item changes.
- Presence avatars per space; "X is editing" indicator per note with soft lock.
- Reconnect with state resync.

### Invitations
- Owner invites by email; link with random token, expires after 7 days, revocable.
- Invitee logs in via central auth, then accepts. Members can leave; owners can remove members.

### PWA
- Installable, offline read of last-synced data, queued writes replayed on reconnect (phase 7).

## Acceptance criteria

- A user can create a note on a phone in at most 3 taps and 5 seconds.
- Two devices see each other's edits within ~1 second.
- Assigning a task or mentioning a user shows a notification to that user.
- Non-members get 403/404 for any space data over HTTP and WebSocket.
- List and board views show identical items.
- Limits are enforced server-side and surfaced as clear UI messages.
- Lighthouse mobile performance >= 90 on the space list.
- Data survives Worker restarts and Durable Object eviction.
