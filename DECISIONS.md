# Decisions

## Accepted

| # | Decision | Reason |
|---|---|---|
| 1 | Product is a shared notebook (list first, board optional), not a Miro clone or Trello clone | Fits the author's Apple Notes habit; board view gives the FigJam feel without infinite canvas |
| 2 | Notes, checklists, tasks are reusable content; board is only a view | Same data in list, board, search, My tasks |
| 3 | No tldraw | Licensing and complexity; a bounded card surface is enough |
| 4 | No CRDT/Yjs in MVP; last-write-wins with versions and soft locks | Small groups, item-level edits |
| 5 | D1 as source of truth, Durable Object per space for realtime | Queryable cross-space data, cheap coordination |
| 6 | No general chat; comments attach to items | Avoid building a messenger |
| 7 | Use platform auth, app shell and design tokens | Consistency with the imantas.de ecosystem |
| 8 | No WASM | No compute bottleneck |
| 9 | PWA from the start | Installable on family phones without an app store |
| 10 | Holiday planning stays in the separate vacation planner | Avoid diluting the product |

## Open questions

1. Final product name and subdomain (`together.imantas.de` is a placeholder).
2. How checklist items are serialized between `notes.body` and `tasks` (markdown lines with task ids vs. structured blocks).
3. Email provider for invitations (Cloudflare Email, Resend, or share-link only for the MVP).
4. Notification delivery to a user across spaces: via space DOs or a per-user `UserInbox` DO.
5. Space limit per user: the early idea was 3 boards, now relaxed to 5 shared spaces; confirm.
6. Whether the private space syncs across the author's own devices through the same realtime path (recommended: yes).
7. Web Push on iOS requires an installed PWA; accept this limitation?
