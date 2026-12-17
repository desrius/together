# Implementation Roadmap

Work one phase at a time. Each phase ends with passing `pnpm build` and `pnpm test`, plus its exit criteria. Do not start the next phase before the current one is reviewed.

## Phase 0: Scaffold
- pnpm workspace with `apps/web`, `apps/api`, `packages/core`, `packages/database`.
- Vite + React + TS PWA shell with `AppShell`, design tokens, routing, bottom navigation.
- Worker with JWT verification, `/api/me`, D1 binding, first migration, wrangler config.
- Exit: logged-in user sees an empty Notes screen on a phone viewport; unauthenticated requests get 401.

## Phase 1: Spaces and notes (single user)
- Spaces CRUD, private default space, limits module.
- Notes CRUD, colours, pin, archive, search (FTS), autosave.
- Notes list and full-screen editor, quick-add button.
- Exit: usable as a private notebook; data persists; Playwright mobile test for create/edit/search.

## Phase 2: Checklists and tasks
- Checklist items as `tasks` rows, checkbox UI, progress in list.
- Assignee and due date fields (assignee limited to members, only self in private spaces).
- "My tasks" screen.
- Exit: checklists work end to end; My tasks groups by due date.

## Phase 3: Sharing
- Invitations (create, preview, accept, revoke), member list, leave/remove.
- Membership and role enforcement everywhere; authorization test suite from SECURITY.md.
- Exit: a second account can join and see shared notes via HTTP (refresh to update).

## Phase 4: Realtime
- `SpaceRoom` Durable Object, hibernating WebSockets, protocol from `packages/core`.
- Live note/task updates, presence avatars, soft locks, reconnect and resync.
- Exit: two browsers show each other's edits within about a second; dropping the network and reconnecting restores state.

## Phase 5: Comments, mentions, notifications
- Comments, mention picker, mention parsing on the server.
- Notifications on mention, assignment and completion; inbox screen with unread badge; live toast.
- Exit: a mention on device A produces a toast and inbox entry on device B.

## Phase 6: Board view
- Per-space list/board toggle, card positions, drag with dnd-kit touch sensors, size tiers, "Tidy up".
- Live card movement over the realtime channel.
- Exit: same items in both views; moving a card updates the other device on drop.

## Phase 7: PWA and polish
- Manifest, install prompt, service worker, offline read cache, IndexedDB mutation queue.
- Optional Web Push for notifications.
- Accessibility pass, dark mode, German/English strings, empty states, performance budget.
- Exit: installable on iOS and Android; Lighthouse mobile >= 90.

## Phase 8: Release
- Cloudflare project, `together.imantas.de`, CI (install, typecheck, test, build, deploy).
- Register in platform app catalog; privacy note; monitor DO usage against the free tier.

## Later (not scheduled)
Recurring tasks, time-based reminders, decision/voting cards, templates, attachments (R2), checklist templates for shopping or packing.
