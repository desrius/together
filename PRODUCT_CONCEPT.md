# Product Concept

## Why build this

The author already uses Apple Notes daily. Apple Notes is excellent at writing, storing and basic
sharing, so Together must not try to beat it at that. The gap:

- Notes that become actionable (assignee, due date, status) without leaving the note.
- Light visual organisation (FigJam/Miro feel) without the weight of an infinite canvas.
- Small-group collaboration (author, spouse, a few others) with presence and mentions.
- One consistent experience on phone and desktop, inside the imantas.de ecosystem.

If a feature is something Apple Notes already does well (attachments, scanning, rich formatting),
it is out of scope.

## Core idea: one content model, several views

Notes, checklists and tasks are reusable content objects. They live in a **space** and can be shown as:

- **List view** (default): fast capture, search, reading. Apple Notes feel.
- **Board view** (opt-in per space): the same items as freely arranged cards. Simplified FigJam.

Moving a note onto a board never creates a different object. A note has an optional board position.

## Building blocks

| Block | Purpose |
|---|---|
| Space | Container. Private (one person) or shared (up to 4 people). |
| Note | Title and text. Can contain checklist items and tasks. |
| Checklist item | Checkbox line inside a note. |
| Task | A checklist item or note with assignee, due date, status. |
| Comment | Conversation attached to a note or task. Supports @mentions. |
| Card | A note's position/size/colour on the board view. |

## Product principles

1. Mobile first, one-thumb operation. Quick-add is always reachable.
2. Opens like Apple Notes, not like a whiteboard.
3. Content is reusable across list, board and search.
4. Collaboration is item-level and boring: last-write-wins plus soft locks, no CRDT in the MVP.
5. No general chat. Comments belong to items.
6. Free-tier friendly on Cloudflare.
7. Reuse the platform: auth, app shell, design tokens.

## Non-goals

Infinite canvas, freehand drawing, connectors, rich text, file uploads, public boards, voting,
templates, calendar, holiday planning (a separate app exists), AI features, paid plans.

## Success definition

The author and his wife can each open the app on a phone, capture a note or task in under five
seconds, and see each other's changes live. The author prefers it to Apple Notes for shared things.
