# UX and Interaction (Mobile First)

Design for a 390px-wide phone first, then scale up. Use `@desrius/design-tokens` and
`@desrius/app-shell`; do not build a custom global header or app switcher.

## Navigation

Bottom tab bar (mobile), left sidebar (>= 900px):

1. **Notes**: notes in the current space (list or board view)
2. **Tasks**: "My tasks" across spaces
3. **Inbox**: mentions, assignments, invitations
4. **Spaces**: switch/create spaces, members, settings

A floating **+** button (thumb zone, bottom right) opens quick-add: Note, Checklist, Task.

## Screens

### Notes list (default)
- Search field on top, pinned notes first, then by last modified.
- Each row: title, first line preview, checklist progress (2/5), colour, labels, member avatars if shared.
- Filter notes by label without leaving the current list or board.
- Swipe left: archive. Swipe right: pin. Long press: more actions.

### Note editor
- Full-screen sheet, slides up. Title, body, checklist lines, and editable labels.
- Toolbar above the keyboard: checklist toggle, @mention, assign, due date, colour.
- Autosave. Header shows "Saved" / "Offline" and avatars of who else is in the note.
- Comments section below the body, collapsed to the last comment.

### Board view
- Cards in a scrollable bounded surface. Tap opens editor, long-press then drag moves.
- "Tidy up" button arranges cards into a grid (recovers from messy layouts).
- Toggle list/board in the space header.

### My tasks
- Sections: Overdue, Today, This week, Later, No date. Checkbox completes inline.

### Inbox
- Items: "Anna mentioned you in Shopping", "Anna assigned you: Buy shoes". Tap to open the note scrolled to the comment.
- In-app toast with live notifications when the app is open.

### Invite flow
- Space settings, Invite, enter email, share link sheet (native share).
- Invitee opens the link, logs in, sees a "Join <space>" screen, accepts.

## Interaction rules

- Touch targets at least 44x44px.
- Optimistic updates everywhere; show a subtle sync indicator, never block typing.
- Undo snackbar for delete and archive.
- Respect `prefers-reduced-motion` and dark mode.
- Soft lock: if someone else is editing a note, show "Anna is editing" and allow viewing; offer "Edit anyway" after 30s of inactivity.
- Empty states explain the next action in one sentence.
- German first, English second; all strings go through one i18n module.

## Visual style

Soft pastel note colours, rounded corners, subtle shadows, system font stack, fast (<150ms) transitions.
